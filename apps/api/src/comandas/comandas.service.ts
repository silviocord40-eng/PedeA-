import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  calcularTroco,
  diaDaComanda,
  type FormaRecebimento,
  formaSugerida,
  RecebimentoInvalidoError,
  statusFinal,
} from '@pedeai/shared';
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { FiscalService } from '../fiscal/fiscal.service.js';
import { DB, type Db } from '../db/db.js';
import { caixas, comandas, contasMesa, funcionarios, itensPedido, mesas, pedidos, restaurantes, usuarios } from '../db/schema.js';

type Pedido = typeof pedidos.$inferSelect;
type Comanda = typeof comandas.$inferSelect;
/** O banco ou uma transação em andamento. */
type Executor = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

const FUSO_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const PAGO_PELO_APP = ['pix', 'cartao'];

export type Situacao = 'aberta' | 'fechada' | 'cancelada';

/**
 * Comandas: cada pedido que chega ao restaurante ganha uma, numerada por dia.
 * O caixa fecha a comanda quando recebe (ou confere o que já foi pago pelo app).
 */
@Injectable()
export class ComandasService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fiscal: FiscalService,
  ) {}

  /** Abre a comanda do pedido com o próximo número do dia. Se o pedido já tem comanda, não faz nada. */
  async abrir(ex: Executor, pedido: Pedido, agora = new Date()) {
    const [existente] = await ex.select({ id: comandas.id }).from(comandas).where(eq(comandas.pedidoId, pedido.id));
    if (existente) return;
    const dia = diaDaComanda(agora);
    // Incrementa o contador na própria linha do restaurante: dois pedidos ao mesmo tempo não pegam o mesmo número.
    const [contador] = await ex
      .update(restaurantes)
      .set({
        ultimaComanda: sql`case when ${restaurantes.diaUltimaComanda} = ${dia} then ${restaurantes.ultimaComanda} + 1 else 1 end`,
        diaUltimaComanda: dia,
      })
      .where(eq(restaurantes.id, pedido.restauranteId))
      .returning({ numero: restaurantes.ultimaComanda });
    await ex
      .insert(comandas)
      .values({
        restauranteId: pedido.restauranteId,
        pedidoId: pedido.id,
        numero: contador.numero,
        dia,
        valorCentavos: pedido.totalCentavos,
        abertaEm: agora,
      })
      .onConflictDoNothing({ target: comandas.pedidoId });
  }

  /** Pedido recusado ou cancelado: a comanda aberta é cancelada junto. */
  async cancelarDoPedido(pedidoId: string) {
    await this.db
      .update(comandas)
      .set({ situacao: 'cancelada' })
      .where(and(eq(comandas.pedidoId, pedidoId), eq(comandas.situacao, 'aberta')));
  }

  /** Número e situação da comanda de cada pedido (para o painel de pedidos). */
  async dosPedidos(pedidoIds: string[]) {
    if (pedidoIds.length === 0) return new Map<string, { id: string; numero: number; situacao: Situacao }>();
    const lista = await this.db
      .select({ id: comandas.id, pedidoId: comandas.pedidoId, numero: comandas.numero, situacao: comandas.situacao })
      .from(comandas)
      .where(inArray(comandas.pedidoId, pedidoIds));
    return new Map(lista.map(({ pedidoId, ...c }) => [pedidoId, c]));
  }

  /**
   * Comandas do dia (padrão: hoje), mais as que continuam abertas de dias anteriores, e o fechamento do caixa:
   * o que foi recebido no dia, por forma de pagamento.
   */
  async listar(restauranteId: string, filtro: { dia?: string }, agora = new Date()) {
    const dia = filtro.dia ?? diaDaComanda(agora);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(`${dia}T00:00:00Z`))) {
      throw new BadRequestException('Data inválida. Use AAAA-MM-DD.');
    }
    const inicio = new Date(Date.parse(`${dia}T00:00:00Z`) + FUSO_MS);
    const fim = new Date(inicio.getTime() + DIA_MS);

    const linhas = await this.db
      .select({
        comanda: comandas,
        pedido: pedidos,
        mesa: mesas.numero,
        fechamentoPedidoEm: contasMesa.fechamentoPedidoEm,
        formaPreferida: contasMesa.formaPreferida,
        fechadaPorNome: usuarios.nome,
      })
      .from(comandas)
      .innerJoin(pedidos, eq(pedidos.id, comandas.pedidoId))
      .leftJoin(contasMesa, eq(contasMesa.id, pedidos.contaMesaId))
      .leftJoin(mesas, eq(mesas.id, contasMesa.mesaId))
      .leftJoin(usuarios, eq(usuarios.id, comandas.fechadaPor))
      .where(
        and(
          eq(comandas.restauranteId, restauranteId),
          or(
            eq(comandas.dia, dia),
            eq(comandas.situacao, 'aberta'),
            and(gte(comandas.fechadaEm, inicio), lt(comandas.fechadaEm, fim)),
          ),
        ),
      )
      .orderBy(desc(comandas.dia), desc(comandas.numero))
      .limit(500);

    const itens = linhas.length
      ? await this.db
          .select()
          .from(itensPedido)
          .where(
            inArray(
              itensPedido.pedidoId,
              linhas.map((l) => l.pedido.id),
            ),
          )
          .orderBy(asc(itensPedido.id))
      : [];
    const garcons = await this.nomesGarcons(linhas.map((l) => l.pedido.garcomId));
    const notas = await this.fiscal.dasComandas(linhas.map((l) => l.comanda.notaFiscalId));

    const lista = linhas.map(({ comanda, pedido, mesa, fechamentoPedidoEm, formaPreferida, fechadaPorNome }) => ({
      ...this.publicar(comanda),
      /** Loja "Com fiscal": a nota desta venda. */
      nota: (comanda.notaFiscalId && notas.get(comanda.notaFiscalId)) || null,
      formaSugerida: formaSugerida(pedido.formaPagamento) ?? formaPreferida,
      /** Mesa: o cliente pediu pelo QR Code para fechar a comanda. */
      fechamentoPedidoEm,
      fechadaPorNome,
      pedido: {
        id: pedido.id,
        numero: pedido.id.slice(0, 4).toUpperCase(),
        modo: pedido.modo,
        status: pedido.status,
        nomeCliente: pedido.nomeCliente,
        telefoneCliente: pedido.telefoneCliente,
        mesa,
        garcom: pedido.garcomId ? (garcons.get(pedido.garcomId) ?? null) : null,
        formaPagamento: pedido.formaPagamento,
        trocoParaCentavos: pedido.trocoParaCentavos,
        subtotalCentavos: pedido.subtotalCentavos,
        taxaEntregaCentavos: pedido.taxaEntregaCentavos,
        totalCentavos: pedido.totalCentavos,
        observacao: pedido.observacao,
        criadoEm: pedido.criadoEm,
        itens: itens
          .filter((i) => i.pedidoId === pedido.id)
          .map((i) => ({
            nome: i.nome,
            quantidade: i.quantidade,
            precoUnitarioCentavos: i.precoUnitarioCentavos,
            adicionais: i.adicionaisTexto,
            observacao: i.observacao,
            brinde: i.brinde,
          })),
      },
    }));

    const fechadasNoDia = lista.filter(
      (c) => c.situacao === 'fechada' && c.fechadaEm && c.fechadaEm >= inicio && c.fechadaEm < fim,
    );
    const abertas = lista.filter((c) => c.situacao === 'aberta');
    const porForma: Record<string, { quantidade: number; totalCentavos: number }> = {};
    for (const c of fechadasNoDia) {
      const chave = c.forma ?? 'nao_informada';
      porForma[chave] ??= { quantidade: 0, totalCentavos: 0 };
      porForma[chave].quantidade++;
      porForma[chave].totalCentavos += c.valorCentavos;
    }
    return {
      dia,
      emiteNota: await this.fiscal.ativa(restauranteId),
      comandas: lista,
      resumo: {
        abertas: { quantidade: abertas.length, totalCentavos: soma(abertas) },
        fechadas: { quantidade: fechadasNoDia.length, totalCentavos: soma(fechadasNoDia) },
        canceladas: lista.filter((c) => c.situacao === 'cancelada' && c.dia === dia).length,
        porForma,
        trocoCentavos: fechadasNoDia.reduce((t, c) => t + (c.trocoCentavos ?? 0), 0),
      },
    };
  }

  /**
   * O caixa fecha a comanda: informa como recebeu e, em dinheiro, quanto recebeu (para o troco).
   * Pedido pago pelo app fecha como "app" (o caixa só confere).
   */
  async fechar(
    restauranteId: string,
    comandaId: string,
    usuarioId: string,
    dados: { forma?: FormaRecebimento; recebidoCentavos?: number | null; cpf?: string },
  ) {
    const { comanda, pedido } = await this.buscar(restauranteId, comandaId);
    if (comanda.situacao === 'fechada') throw new ConflictException(`A comanda ${comanda.numero} já foi fechada.`);
    if (comanda.situacao === 'cancelada' || pedido.status === 'cancelado' || pedido.status === 'recusado') {
      throw new ConflictException(`A comanda ${comanda.numero} foi cancelada junto com o pedido.`);
    }
    const pagoPeloApp = PAGO_PELO_APP.includes(pedido.formaPagamento ?? '');
    const forma = pagoPeloApp ? 'app' : (dados.forma ?? formaSugerida(pedido.formaPagamento));
    if (!forma) throw new BadRequestException('Informe como o cliente pagou: dinheiro, débito, crédito ou Pix.');
    if (forma === 'app') {
      if (!pagoPeloApp) throw new BadRequestException('Este pedido não foi pago pelo app. Escolha como o cliente pagou.');
      if (dados.recebidoCentavos != null && dados.recebidoCentavos !== comanda.valorCentavos) {
        throw new BadRequestException('Pedido pago pelo app não tem troco.');
      }
    }
    let valores: { recebidoCentavos: number; trocoCentavos: number };
    try {
      valores =
        forma === 'app'
          ? { recebidoCentavos: comanda.valorCentavos, trocoCentavos: 0 }
          : calcularTroco(comanda.valorCentavos, forma, dados.recebidoCentavos);
    } catch (e) {
      if (e instanceof RecebimentoInvalidoError) throw new BadRequestException(e.message);
      throw e;
    }
    const caixaId = await this.caixaAberto(restauranteId);
    // A nota fiscal entra na fila junto com o fechamento: uma venda paga nunca fica sem ela.
    const { fechada, nota } = await this.db.transaction(async (tx) => {
      const [fechada] = await tx
        .update(comandas)
        .set({ situacao: 'fechada', forma, ...valores, fechadaPor: usuarioId, fechadaEm: new Date(), caixaId })
        .where(and(eq(comandas.id, comanda.id), eq(comandas.situacao, 'aberta')))
        .returning();
      if (!fechada) throw new ConflictException('A comanda mudou enquanto você mexia nela. Atualize a tela.');
      return { fechada, nota: await this.fiscal.criar(tx, restauranteId, [fechada.id], dados.cpf) };
    });
    this.fiscal.enviarLogo(nota);
    if (pedido.contaMesaId) await this.liberarMesaSeTudoPago(pedido.contaMesaId);
    return this.publicar(fechada);
  }

  /** Reabre uma comanda fechada por engano (o pedido não pode estar cancelado). */
  async reabrir(restauranteId: string, comandaId: string) {
    const { comanda, pedido } = await this.buscar(restauranteId, comandaId);
    if (comanda.situacao !== 'fechada') throw new ConflictException(`A comanda ${comanda.numero} não está fechada.`);
    if (pedido.status === 'cancelado' || pedido.status === 'recusado') {
      throw new ConflictException('O pedido desta comanda foi cancelado.');
    }
    if (comanda.caixaId) {
      const [caixa] = await this.db.select().from(caixas).where(eq(caixas.id, comanda.caixaId));
      if (caixa?.fechadoEm) throw new ConflictException('O caixa em que esta comanda entrou já foi fechado.');
    }
    if (pedido.contaMesaId) {
      const [conta] = await this.db.select().from(contasMesa).where(eq(contasMesa.id, pedido.contaMesaId));
      if (conta?.pagaEm) throw new ConflictException('A conta desta mesa já foi fechada.');
    }
    // A nota do pedido pago pelo app não depende do caixa: continua valendo.
    if (comanda.notaFiscalId && comanda.forma !== 'app') await this.fiscal.desfazerParaReabrir(comanda.notaFiscalId);
    const [aberta] = await this.db
      .update(comandas)
      .set({
        situacao: 'aberta',
        forma: null,
        recebidoCentavos: null,
        trocoCentavos: null,
        fechadaPor: null,
        fechadaEm: null,
        caixaId: null,
      })
      .where(and(eq(comandas.id, comanda.id), eq(comandas.situacao, 'fechada')))
      .returning();
    if (!aberta) throw new ConflictException('A comanda mudou enquanto você mexia nela. Atualize a tela.');
    return this.publicar(aberta);
  }

  /** Conta da mesa fechada de uma vez: fecha as comandas abertas dos pedidos dela. */
  async fecharDaConta(
    restauranteId: string,
    contaMesaId: string,
    usuarioId: string,
    forma: FormaRecebimento | null,
    cpf?: string,
  ) {
    if (forma === 'app') throw new BadRequestException('Pedido da mesa não é pago pelo app.');
    if (!forma && (await this.fiscal.ativa(restauranteId)))
      throw new BadRequestException('Informe como a mesa pagou: a nota fiscal precisa da forma de pagamento.');
    const daConta = this.db
      .select({ id: pedidos.id })
      .from(pedidos)
      .where(eq(pedidos.contaMesaId, contaMesaId));
    const caixaId = await this.caixaAberto(restauranteId);
    // A mesa inteira sai numa nota só.
    const nota = await this.db.transaction(async (tx) => {
      const fechadas = await tx
        .update(comandas)
        .set({
          situacao: 'fechada',
          forma,
          recebidoCentavos: comandas.valorCentavos,
          trocoCentavos: 0,
          fechadaPor: usuarioId,
          fechadaEm: new Date(),
          caixaId,
        })
        .where(and(inArray(comandas.pedidoId, daConta), eq(comandas.situacao, 'aberta')))
        .returning({ id: comandas.id });
      return this.fiscal.criar(
        tx,
        restauranteId,
        fechadas.map((c) => c.id),
        cpf,
      );
    });
    this.fiscal.enviarLogo(nota);
  }

  /**
   * Quando a última comanda de uma mesa é fechada e nenhum pedido dela está em andamento,
   * a conta da mesa fecha sozinha: a mesa fica livre para os próximos clientes.
   */
  private async liberarMesaSeTudoPago(contaMesaId: string) {
    const daConta = await this.db
      .select({ status: pedidos.status, situacao: comandas.situacao })
      .from(pedidos)
      .leftJoin(comandas, eq(comandas.pedidoId, pedidos.id))
      .where(eq(pedidos.contaMesaId, contaMesaId));
    const tudoPago = daConta.every((p) => statusFinal(p.status) && p.situacao !== 'aberta');
    if (!tudoPago) return;
    await this.db
      .update(contasMesa)
      .set({ pagaEm: new Date() })
      .where(and(eq(contasMesa.id, contaMesaId), isNull(contasMesa.pagaEm)));
  }

  /** Caixa aberto agora, onde entram as comandas recebidas (null: o caixa ainda não foi aberto). */
  private async caixaAberto(restauranteId: string): Promise<string | null> {
    const [caixa] = await this.db
      .select({ id: caixas.id })
      .from(caixas)
      .where(and(eq(caixas.restauranteId, restauranteId), isNull(caixas.fechadoEm)))
      .limit(1);
    return caixa?.id ?? null;
  }

  private async buscar(restauranteId: string, comandaId: string) {
    if (!idValido(comandaId)) throw new NotFoundException('Comanda não encontrada.');
    const [linha] = await this.db
      .select({ comanda: comandas, pedido: pedidos })
      .from(comandas)
      .innerJoin(pedidos, eq(pedidos.id, comandas.pedidoId))
      .where(and(eq(comandas.id, comandaId), eq(comandas.restauranteId, restauranteId)))
      .limit(1);
    if (!linha) throw new NotFoundException('Comanda não encontrada.');
    return linha;
  }

  private async nomesGarcons(ids: (string | null)[]) {
    const unicos = [...new Set(ids.filter((id): id is string => !!id))];
    if (unicos.length === 0) return new Map<string, string>();
    const lista = await this.db
      .select({ id: funcionarios.id, nome: funcionarios.nome })
      .from(funcionarios)
      .where(inArray(funcionarios.id, unicos));
    return new Map(lista.map((g) => [g.id, g.nome]));
  }

  private publicar(c: Comanda) {
    const { restauranteId: _r, fechadaPor: _f, notaFiscalId: _n, ...resto } = c;
    return resto;
  }
}

function soma(lista: { valorCentavos: number }[]) {
  return lista.reduce((t, c) => t + c.valorCentavos, 0);
}
