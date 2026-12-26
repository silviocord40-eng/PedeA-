import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type CodigosFiscais, faltaNosCodigos } from '@pedeai/shared';
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { cifrar, decifrar } from '../comum/segredo.js';
import { idValido } from '../comum/validar.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import {
  comandas,
  contasFiscais,
  type DadosDaNota,
  itensCardapio,
  itensPedido,
  notasFiscais,
  pedidos,
  restaurantes,
} from '../db/schema.js';
import { ErroFocus, FocusNfe, type NotaFocus } from './focus-nfe.js';
import { montarNota } from './montar-nota.js';

type Nota = typeof notasFiscais.$inferSelect;
type Conta = typeof contasFiscais.$inferSelect;
type Transacao = Parameters<Parameters<Db['transaction']>[0]>[0];

const MINUTO_MS = 60_000;
/** Quem travou a nota há mais tempo que isto caiu no meio do caminho. */
const TRAVA_VALE_MS = 3 * MINUTO_MS;
const SEM_CODIGOS: CodigosFiscais = { ncm: null, cfop: null, csosn: null, cest: null, origem: null };

/** Referência da nota na Focus NFe: só letras e números. */
const refDaNota = (id: string) => id.replaceAll('-', '');

/**
 * Nota fiscal (NFC-e) das lojas "Com fiscal". A venda paga entra na fila na mesma transação do caixa e a nota sai em
 * seguida, sem segurar quem está atendendo: se o emissor estiver fora do ar, ela é tentada de novo sozinha.
 */
@Injectable()
export class FiscalService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Fiscal');
  private relogio?: NodeJS.Timeout;
  private conferindo = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly focus: FocusNfe,
  ) {}

  onApplicationBootstrap() {
    this.relogio = setInterval(() => void this.processarFila(), MINUTO_MS);
    this.relogio.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.relogio);
  }

  // ---------- Minha loja ----------

  async situacao(restauranteId: string) {
    const conta = await this.conta(restauranteId);
    const [{ paraCorrigir }] = await this.db
      .select({ paraCorrigir: sql<number>`count(*)::int` })
      .from(notasFiscais)
      .where(
        and(
          eq(notasFiscais.restauranteId, restauranteId),
          gt(notasFiscais.criadoEm, new Date(Date.now() - 30 * 24 * 60 * MINUTO_MS)),
          or(eq(notasFiscais.situacao, 'rejeitada'), isNotNull(notasFiscais.cancelamentoErro)),
        ),
      );
    return {
      ativo: !!conta?.ativo,
      temChave: !!conta?.chave,
      chaveRecusada: !!conta?.chaveRecusada,
      /** Notas de teste, sem valor fiscal. */
      teste: (conta?.chave ? conta.ambiente : this.config.ambienteFiscal) === 'homologacao',
      /** O PedeAí mudou de ambiente depois que a chave foi colada: a chave de produção é outra. */
      trocarChave: !!conta?.chave && conta.ambiente !== this.config.ambienteFiscal,
      padrao: conta?.padrao ?? SEM_CODIGOS,
      paraCorrigir,
    };
  }

  /** O dono escolhe com ou sem fiscal, cola a chave da Focus NFe e preenche os códigos padrão dos produtos. */
  async salvar(
    restauranteId: string,
    dados: { ativo?: boolean; chave?: string; padrao?: Partial<CodigosFiscais> },
  ) {
    const atual = await this.conta(restauranteId);
    const padrao = { ...(atual?.padrao ?? SEM_CODIGOS), ...dados.padrao };
    if (dados.chave) await this.conferirChave(dados.chave);
    const ativo = dados.ativo ?? atual?.ativo ?? false;
    if (ativo) {
      if (!dados.chave && !atual?.chave) throw new BadRequestException('Cole a chave de acesso da Focus NFe.');
      const falta = faltaNosCodigos(padrao);
      if (falta.length)
        throw new BadRequestException(`Preencha o padrão dos produtos com o contador. Falta: ${falta.join(', ')}.`);
    }
    const valores = {
      ativo,
      padrao,
      ...(dados.chave
        ? {
            chave: cifrar(this.config.jwtSecret, dados.chave),
            ambiente: this.config.ambienteFiscal,
            chaveRecusada: false,
          }
        : {}),
    };
    await this.db
      .insert(contasFiscais)
      .values({ restauranteId, ...valores })
      .onConflictDoUpdate({ target: contasFiscais.restauranteId, set: valores });
    if (dados.chave)
      // As notas que esperavam a chave certa saem agora.
      await this.db
        .update(notasFiscais)
        .set({ proximaTentativaEm: new Date() })
        .where(and(eq(notasFiscais.restauranteId, restauranteId), eq(notasFiscais.situacao, 'pendente')));
    return this.situacao(restauranteId);
  }

  /** Pergunta por uma nota que não existe: com a chave certa a resposta é "não encontrada"; com a errada, acesso negado. */
  private async conferirChave(chave: string) {
    try {
      await this.focus.consultar(this.config.ambienteFiscal, chave, 'conferenciadachave');
    } catch (e) {
      if (e instanceof ErroFocus && (e.status === 401 || e.status === 403))
        throw new BadRequestException(
          this.config.ambienteFiscal === 'homologacao'
            ? 'A Focus NFe não aceitou esta chave. Copie a chave de homologação da sua empresa.'
            : 'A Focus NFe não aceitou esta chave. Copie a chave de produção da sua empresa.',
        );
      this.logger.warn(`Chave não conferida: ${(e as Error).message}`);
      throw new ServiceUnavailableException('A Focus NFe não respondeu agora. Tente de novo em alguns minutos.');
    }
  }

  async ativa(restauranteId: string): Promise<boolean> {
    return !!(await this.conta(restauranteId))?.ativo;
  }

  private async conta(restauranteId: string, ex: Db | Transacao = this.db): Promise<Conta | null> {
    const [c] = await ex.select().from(contasFiscais).where(eq(contasFiscais.restauranteId, restauranteId)).limit(1);
    return c ?? null;
  }

  // ---------- Venda paga ----------

  /**
   * Põe na fila a nota destas comandas (uma nota só para todas). Não faz nada na loja sem fiscal, na venda de graça e
   * na comanda que já tem nota. Depois da transação, chame `enviarLogo` com o id devolvido.
   */
  async criar(tx: Transacao, restauranteId: string, comandaIds: string[], cpf?: string): Promise<string | null> {
    if (!comandaIds.length) return null;
    const conta = await this.conta(restauranteId, tx);
    if (!conta?.ativo) return null;
    const travadas = await tx
      .select()
      .from(comandas)
      .where(and(inArray(comandas.id, comandaIds), eq(comandas.restauranteId, restauranteId)))
      .orderBy(asc(comandas.id))
      .for('update');
    const anteriores = travadas.map((c) => c.notaFiscalId).filter((id): id is string => !!id);
    const canceladas = anteriores.length
      ? await tx
          .select({ id: notasFiscais.id })
          .from(notasFiscais)
          .where(and(inArray(notasFiscais.id, anteriores), eq(notasFiscais.situacao, 'cancelada')))
      : [];
    const livres = travadas.filter((c) => !c.notaFiscalId || canceladas.some((n) => n.id === c.notaFiscalId));
    const valorCentavos = livres.reduce((t, c) => t + c.valorCentavos, 0);
    if (valorCentavos === 0) return null;
    const [nota] = await tx
      .insert(notasFiscais)
      .values({
        restauranteId,
        ambiente: conta.ambiente,
        valorCentavos,
        numerosComandas: livres.map((c) => c.numero).sort((a, b) => a - b),
        dados: cpf ? { cpf } : {},
      })
      .returning({ id: notasFiscais.id });
    await tx
      .update(comandas)
      .set({ notaFiscalId: nota.id })
      .where(
        inArray(
          comandas.id,
          livres.map((c) => c.id),
        ),
      );
    return nota.id;
  }

  /** Envia sem fazer o caixa esperar. */
  enviarLogo(notaId: string | null) {
    if (notaId) void this.processar(notaId).catch((e: Error) => this.logger.error(`Nota ${notaId}: ${e.message}`));
  }

  /**
   * Pedido pago pelo app que ficou pronto: a nota sai antes de ele deixar a loja, sem esperar o caixa conferir. Antes
   * disso o pedido ainda pode ser cancelado, e a nota só aceita cancelamento por 30 minutos.
   */
  async pedidoPagoFicouPronto(restauranteId: string, pedidoId: string) {
    const nota = await this.db.transaction(async (tx) => {
      const [c] = await tx.select({ id: comandas.id }).from(comandas).where(eq(comandas.pedidoId, pedidoId));
      return c ? this.criar(tx, restauranteId, [c.id]) : null;
    });
    this.enviarLogo(nota);
  }

  // ---------- Cancelamento ----------

  /** Pedido cancelado: a nota dele, se houver, é cancelada junto. */
  async cancelarDoPedido(pedidoId: string, motivo: string) {
    const nota = await this.doPedido(pedidoId);
    if (!nota || nota.situacao === 'cancelada') return;
    await this.pedirCancelamento(nota.id, motivo);
    this.enviarLogo(nota.id);
  }

  /** O caixa quer reabrir a comanda: só depois de cancelar a nota que saiu com ela. */
  async desfazerParaReabrir(notaId: string) {
    const nota = await this.buscar(notaId);
    if (!nota || nota.situacao === 'cancelada') return;
    await this.pedirCancelamento(nota.id, 'Forma de pagamento registrada errada');
    await this.processar(nota.id);
    const depois = await this.buscar(notaId);
    if (depois?.situacao === 'cancelada') return;
    if (depois?.cancelamentoErro) {
      // A comanda continua fechada, com a nota valendo.
      await this.gravar(nota.id, { cancelarMotivo: null, cancelamentoErro: null });
      throw new ConflictException(
        `A nota fiscal desta comanda não pôde ser cancelada: ${depois.cancelamentoErro}`,
      );
    }
    throw new ConflictException(
      'A nota fiscal desta comanda está sendo cancelada. Tente reabrir em alguns minutos.',
    );
  }

  /** Pedido com nota valendo não pode ser apagado: precisa ser cancelado antes, para a nota sair junto. */
  async exigirSemNota(pedidoId: string) {
    const nota = await this.doPedido(pedidoId);
    if (nota && nota.situacao !== 'cancelada' && !nota.cancelarMotivo)
      throw new ConflictException('Este pedido tem nota fiscal. Cancele o pedido antes de excluir, para cancelar a nota.');
  }

  private async pedirCancelamento(notaId: string, motivo: string) {
    await this.db
      .update(notasFiscais)
      .set({ cancelarMotivo: motivo.slice(0, 200), cancelamentoErro: null, proximaTentativaEm: new Date() })
      .where(eq(notasFiscais.id, notaId));
  }

  // ---------- Caixa e cliente ----------

  /** O caixa completou os dados do cliente, ou os códigos foram corrigidos: tenta emitir de novo agora. */
  async corrigir(restauranteId: string, notaId: string, dados: DadosDaNota) {
    const nota = idValido(notaId) ? await this.buscar(notaId) : null;
    if (!nota || nota.restauranteId !== restauranteId) throw new NotFoundException('Nota não encontrada.');
    if (nota.situacao === 'autorizada' || nota.situacao === 'cancelada')
      throw new ConflictException(`Esta nota já foi ${nota.situacao}.`);
    await this.db
      .update(notasFiscais)
      .set({ situacao: 'pendente', dados: { ...nota.dados, ...dados }, proximaTentativaEm: new Date() })
      .where(and(eq(notasFiscais.id, nota.id), inArray(notasFiscais.situacao, ['pendente', 'rejeitada'])));
    await this.processar(nota.id);
    return this.resumo((await this.buscar(nota.id))!);
  }

  /** Nota de cada comanda, para a tela do caixa. */
  async dasComandas(notaIds: (string | null)[]) {
    const ids = [...new Set(notaIds.filter((id): id is string => !!id))];
    if (!ids.length) return new Map<string, ReturnType<FiscalService['resumo']>>();
    const lista = await this.db.select().from(notasFiscais).where(inArray(notasFiscais.id, ids));
    return new Map(lista.map((n) => [n.id, this.resumo(n)]));
  }

  /** Link da nota para o cliente, quando ela está valendo. */
  async linkDoCliente(pedidoId: string): Promise<{ url: string; teste: boolean } | null> {
    const n = await this.doPedido(pedidoId);
    return n?.situacao === 'autorizada' && n.url ? { url: n.url, teste: n.ambiente === 'homologacao' } : null;
  }

  private resumo(n: Nota) {
    return {
      id: n.id,
      situacao: n.situacao,
      teste: n.ambiente === 'homologacao',
      numero: n.numero,
      url: n.url,
      mensagem: n.cancelamentoErro ?? n.mensagem,
      naoCancelou: !!n.cancelamentoErro,
      comandas: n.numerosComandas,
    };
  }

  private async doPedido(pedidoId: string): Promise<Nota | null> {
    const [l] = await this.db
      .select({ nota: notasFiscais })
      .from(comandas)
      .innerJoin(notasFiscais, eq(notasFiscais.id, comandas.notaFiscalId))
      .where(eq(comandas.pedidoId, pedidoId))
      .limit(1);
    return l?.nota ?? null;
  }

  private async buscar(id: string): Promise<Nota | null> {
    const [n] = await this.db.select().from(notasFiscais).where(eq(notasFiscais.id, id)).limit(1);
    return n ?? null;
  }

  // ---------- Fila ----------

  async processarFila() {
    if (this.conferindo) return;
    this.conferindo = true;
    try {
      const fila = await this.db
        .select({ id: notasFiscais.id })
        .from(notasFiscais)
        .where(and(this.temTrabalho(), lte(notasFiscais.proximaTentativaEm, new Date())))
        .orderBy(asc(notasFiscais.proximaTentativaEm))
        .limit(50);
      for (const { id } of fila)
        await this.processar(id).catch((e: Error) => this.logger.error(`Nota ${id}: ${e.message}`));
    } catch (e) {
      this.logger.error(`Fila de notas não conferida: ${(e as Error).message}`);
    } finally {
      this.conferindo = false;
    }
  }

  private temTrabalho() {
    return or(
      eq(notasFiscais.situacao, 'pendente'),
      // Rejeitada nunca valeu: cancelar é só marcar.
      and(
        inArray(notasFiscais.situacao, ['autorizada', 'rejeitada']),
        isNotNull(notasFiscais.cancelarMotivo),
        isNull(notasFiscais.cancelamentoErro),
      ),
    );
  }

  /** Emite ou cancela a nota, conforme o que falta. Só um de cada vez fala com o emissor sobre a mesma nota. */
  async processar(id: string): Promise<void> {
    const [nota] = await this.db
      .update(notasFiscais)
      .set({ enviandoDesde: new Date(), tentativas: sql`${notasFiscais.tentativas} + 1` })
      .where(
        and(
          eq(notasFiscais.id, id),
          this.temTrabalho(),
          or(
            isNull(notasFiscais.enviandoDesde),
            lt(notasFiscais.enviandoDesde, new Date(Date.now() - TRAVA_VALE_MS)),
          ),
        ),
      )
      .returning();
    if (!nota) return;
    try {
      await this.avancar(nota);
    } catch (e) {
      await this.adiar(nota, e as Error);
    } finally {
      await this.gravar(id, { enviandoDesde: null });
    }
  }

  private async avancar(nota: Nota) {
    let situacao = nota.situacao;
    // Nunca saiu daqui, ou o emissor já recusou: não há o que cancelar lá.
    if (nota.cancelarMotivo && (situacao === 'rejeitada' || (situacao === 'pendente' && nota.tentativas === 1)))
      return this.marcarCancelada(nota.id);

    const conta = await this.conta(nota.restauranteId);
    if (!conta?.chave) throw new Error('A loja não tem a chave do emissor.');
    // Nota de teste que sobrou de antes de a loja passar para a chave de produção: não vale nada.
    if (conta.ambiente !== nota.ambiente) return this.marcarCancelada(nota.id);
    const acesso = [nota.ambiente, decifrar(this.config.jwtSecret, conta.chave), refDaNota(nota.id)] as const;

    if (situacao === 'pendente') {
      // Numa nova tentativa, a anterior pode ter chegado lá mesmo sem resposta: pergunta antes de enviar.
      let resposta = nota.tentativas > 1 ? await this.focus.consultar(...acesso) : null;
      if (!resposta || recusada(resposta)) {
        if (nota.cancelarMotivo) return this.marcarCancelada(nota.id);
        const montada = montarNota(await this.reunir(nota, conta));
        if ('falta' in montada) return this.gravar(nota.id, { situacao: 'rejeitada', mensagem: montada.falta });
        try {
          resposta = await this.focus.emitir(...acesso, montada.nota);
        } catch (e) {
          if (!(e instanceof ErroFocus) || !['already_processed', 'pending_operation'].includes(e.codigo ?? ''))
            throw e;
          resposta = await this.focus.consultar(...acesso);
        }
      }
      situacao = await this.aplicar(nota, resposta);
    }

    // O pedido pode ter sido cancelado enquanto a nota saía.
    const agora = await this.buscar(nota.id);
    if (situacao !== 'autorizada' || !agora?.cancelarMotivo) return;
    let mensagem: string;
    try {
      const r = await this.focus.cancelar(...acesso, `Pedido cancelado pela loja: ${agora.cancelarMotivo}`);
      if (r.status === 'cancelado') return this.marcarCancelada(nota.id);
      mensagem = r.mensagem_sefaz ?? 'A Sefaz não aceitou o cancelamento.';
    } catch (e) {
      if (!(e instanceof ErroFocus) || !semVolta(e)) throw e;
      if ((await this.focus.consultar(...acesso))?.status === 'cancelado') return this.marcarCancelada(nota.id);
      mensagem = e.message;
    }
    await this.gravar(nota.id, { cancelamentoErro: `${mensagem} Fale com o contador.` });
  }

  private async aplicar(nota: Nota, r: NotaFocus | null): Promise<Nota['situacao']> {
    if (r?.status === 'autorizado') {
      await this.gravar(nota.id, {
        situacao: 'autorizada',
        mensagem: null,
        numero: r.numero ?? null,
        serie: r.serie ?? null,
        chave: r.chave_nfe ?? null,
        url: r.caminho_danfe ? this.focus.url(nota.ambiente, r.caminho_danfe) : null,
        autorizadaEm: new Date(),
      });
      return 'autorizada';
    }
    if (r?.status === 'cancelado') {
      await this.marcarCancelada(nota.id);
      return 'cancelada';
    }
    if (r && recusada(r)) {
      await this.gravar(nota.id, {
        situacao: 'rejeitada',
        mensagem: r.mensagem_sefaz ?? 'A Sefaz não autorizou a nota.',
      });
      return 'rejeitada';
    }
    // Ainda em processamento: confere daqui a pouco.
    await this.gravar(nota.id, { proximaTentativaEm: new Date(Date.now() + MINUTO_MS) });
    return 'pendente';
  }

  /** Dados errados esperam alguém corrigir; emissor fora do ar ou chave recusada tentam de novo mais tarde. */
  private async adiar(nota: Nota, e: Error) {
    const chaveRecusada = e instanceof ErroFocus && e.status === 401;
    // Relê: a nota pode ter sido autorizada nesta mesma vez, antes do erro.
    if (e instanceof ErroFocus && semVolta(e) && (await this.buscar(nota.id))?.situacao === 'pendente')
      return this.gravar(nota.id, { situacao: 'rejeitada', mensagem: e.message });
    if (chaveRecusada)
      await this.db
        .update(contasFiscais)
        .set({ chaveRecusada: true })
        .where(eq(contasFiscais.restauranteId, nota.restauranteId));
    this.logger.warn(`Nota ${nota.id} adiada: ${e.message}`);
    const espera = chaveRecusada ? 60 : Math.min(2 ** Math.min(nota.tentativas - 1, 6), 60);
    await this.gravar(nota.id, {
      mensagem: chaveRecusada
        ? 'A Focus NFe recusou a chave de acesso. O dono precisa colar outra em Minha loja.'
        : 'O emissor não respondeu. O PedeAí tenta de novo sozinho.',
      proximaTentativaEm: new Date(Date.now() + espera * MINUTO_MS),
    });
  }

  private async reunir(nota: Nota, conta: Conta) {
    const [loja] = await this.db.select().from(restaurantes).where(eq(restaurantes.id, nota.restauranteId));
    const vendas = await this.db
      .select({ comanda: comandas, pedido: pedidos })
      .from(comandas)
      .innerJoin(pedidos, eq(pedidos.id, comandas.pedidoId))
      .where(eq(comandas.notaFiscalId, nota.id))
      .orderBy(asc(comandas.numero));
    const itens = vendas.length
      ? await this.db
          .select({ linha: itensPedido, produto: itensCardapio })
          .from(itensPedido)
          .leftJoin(itensCardapio, eq(itensCardapio.id, itensPedido.itemId))
          .where(
            inArray(
              itensPedido.pedidoId,
              vendas.map((v) => v.pedido.id),
            ),
          )
          .orderBy(asc(itensPedido.id))
      : [];
    return {
      loja,
      padrao: conta.padrao,
      dados: nota.dados,
      homologacao: nota.ambiente === 'homologacao',
      agora: new Date(),
      vendas: vendas.map(({ comanda, pedido }) => ({
        forma: comanda.forma,
        modo: pedido.modo,
        formaPagamento: pedido.formaPagamento,
        taxaEntregaCentavos: pedido.taxaEntregaCentavos,
        nomeCliente: pedido.nomeCliente,
        cpfNota: pedido.cpfNota,
        enderecoEntrega: pedido.enderecoEntrega,
        itens: itens
          .filter((i) => i.linha.pedidoId === pedido.id)
          .map(({ linha, produto }) => ({
            itemId: linha.itemId,
            nome: linha.nome,
            quantidade: linha.quantidade,
            precoUnitarioCentavos: linha.precoUnitarioCentavos,
            codigos: produto,
          })),
      })),
    };
  }

  private marcarCancelada(id: string) {
    return this.gravar(id, { situacao: 'cancelada', mensagem: null, cancelamentoErro: null, canceladaEm: new Date() });
  }

  private async gravar(id: string, dados: Partial<Nota>): Promise<void> {
    await this.db.update(notasFiscais).set(dados).where(eq(notasFiscais.id, id));
  }
}

const recusada = (r: NotaFocus) => r.status === 'erro_autorizacao' || r.status === 'denegado';

/** O emissor respondeu que não: repetir igual não adianta. */
const semVolta = (e: ErroFocus) => [400, 403, 404, 415, 422].includes(e.status);
