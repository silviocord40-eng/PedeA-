import { Inject, Injectable, Logger } from '@nestjs/common';
import { type Ator, type Area, type Cargo, type StatusPedido, areasDoProfissional } from '@pedeai/shared';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import {
  contasMesa,
  dispositivos,
  entregadores,
  funcionarios,
  itensPedido,
  mesas,
  pedidos,
  restaurantes,
  usuarios,
} from '../db/schema.js';
import { profissionaisBloqueados } from '../funcionarios/bloqueios.js';
import { AvisosPedidos } from './avisos-pedidos.js';
import { EnviadorPush, type MensagemPush } from './enviador-push.js';

type Pedido = typeof pedidos.$inferSelect;

const PARA_O_CLIENTE: Partial<Record<StatusPedido, (numero: string, extra: string) => string>> = {
  aceito: (n) => `O restaurante aceitou o pedido #${n}.`,
  em_preparo: (n) => `O pedido #${n} está em preparo.`,
  pronto: (n) => `O pedido #${n} está pronto e logo sai para entrega.`,
  em_rota: (n, entregador) =>
    `O pedido #${n} saiu para entrega${entregador ? ` com ${entregador}` : ''}. Acompanhe no mapa.`,
  entregue: (n) => `Pedido #${n} entregue. Bom apetite!`,
  recusado: (n) => `O restaurante não pôde aceitar o pedido #${n}. O valor volta para você.`,
};

const PAGO_PELO_APP = new Set(['pix', 'cartao']);

/** Textos que mudam quando o cliente vai buscar na loja. */
const NA_RETIRADA: Partial<Record<StatusPedido, (numero: string) => string>> = {
  pronto: (n) => `O pedido #${n} está pronto. Pode vir retirar na loja!`,
  entregue: (n) => `Pedido #${n} retirado. Bom apetite!`,
};

/** Quem recebe cada aviso. Uma falha aqui nunca derruba o pedido. */
@Injectable()
export class NotificacoesService {
  private readonly logger = new Logger('Notificacoes');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly push: EnviadorPush,
    private readonly avisos: AvisosPedidos,
  ) {}

  async registrar(usuarioId: string, token: string, plataforma: string) {
    await this.db.insert(dispositivos).values({ usuarioId, token, plataforma }).onConflictDoUpdate({
      target: dispositivos.token,
      set: { usuarioId, plataforma },
    });
  }

  async remover(usuarioId: string, token: string) {
    await this.db.delete(dispositivos).where(and(eq(dispositivos.token, token), eq(dispositivos.usuarioId, usuarioId)));
  }

  /** Mudança no pedido que não é de status (ex.: troca de garçom): só atualiza os painéis abertos. */
  aoMudarPedido(pedido: Pick<Pedido, 'id' | 'restauranteId'> & { clienteId?: string | null }) {
    this.avisos.emitir(pedido.restauranteId, pedido.id, pedido.clienteId);
  }

  /**
   * O cliente da mesa pediu, pelo QR Code, para fechar a comanda: atualiza os painéis e avisa na hora
   * o garçom responsável pela mesa (o da mesa e quem atendeu os pedidos dela) e o caixa (com o dono).
   */
  aoPedirFechamento(dados: {
    restauranteId: string;
    pedidoId: string;
    mesa: string;
    totalCentavos: number;
    forma: string | null;
    garcomIds: string[];
    todosGarcons?: boolean;
  }) {
    this.avisos.emitir(dados.restauranteId, dados.pedidoId);
    this.avisarFechamento(dados).catch((e) => this.logger.warn(`Falha ao notificar: ${e}`));
  }

  private async avisarFechamento(dados: {
    restauranteId: string;
    mesa: string;
    totalCentavos: number;
    forma: string | null;
    garcomIds: string[];
    todosGarcons?: boolean;
  }) {
    const total = `Total: ${reais(dados.totalCentavos)}`;
    const forma = dados.forma ? ROTULO_FORMA[dados.forma] ?? dados.forma : null;
    const responsaveis = await this.contasDosGarcons(dados.restauranteId, dados.garcomIds);
    // Mesa com o garçom dela fora do horário (bloqueado): os outros garçons são avisados.
    const chamarTodos = dados.todosGarcons || (dados.garcomIds.length > 0 && !responsaveis.length);
    const garcons = [
      ...new Set([...responsaveis, ...(chamarTodos ? await this.todosOsGarcons(dados.restauranteId) : [])]),
    ];
    await this.enviarPara(garcons, {
      titulo: `Mesa ${dados.mesa} pediu a conta`,
      corpo: `${total}${forma ? ` · vai pagar com ${forma}` : ''}. ${
        dados.forma === 'dinheiro' ? 'Confira se precisa de troco.' : 'Leve a maquininha ou chame o caixa.'
      }`,
      dados: { tela: 'restaurante/mesas' },
    });
    // Quem já foi avisado como garçom não recebe o aviso duas vezes.
    const caixa = (await this.equipe(dados.restauranteId, 'caixa')).filter((id) => !garcons.includes(id));
    await this.enviarPara(caixa, {
      titulo: `Mesa ${dados.mesa} pediu para fechar a comanda`,
      corpo: `${total}${forma ? ` · vai pagar com ${forma}` : ''}`,
      dados: { tela: 'restaurante/caixa' },
    });
  }

  /** Contas no app de todos os garçons da loja, habilitados (mesas sem garçom fixo: todos atendem todas). */
  private async todosOsGarcons(restauranteId: string): Promise<string[]> {
    const lista = await this.db
      .select({ id: funcionarios.id, usuarioId: funcionarios.usuarioId })
      .from(funcionarios)
      .where(
        and(
          eq(funcionarios.restauranteId, restauranteId),
          eq(funcionarios.cargo, 'garcom'),
          eq(funcionarios.ativo, true),
          eq(funcionarios.habilitado, true),
          isNotNull(funcionarios.usuarioId),
        ),
      );
    return [...new Set((await this.semBloqueados(lista)).map((f) => f.usuarioId!))];
  }

  /** Contas no app dos garçons indicados que ainda estão na equipe e habilitados. */
  private async contasDosGarcons(restauranteId: string, garcomIds: string[]): Promise<string[]> {
    if (!garcomIds.length) return [];
    const lista = await this.db
      .select({ id: funcionarios.id, usuarioId: funcionarios.usuarioId })
      .from(funcionarios)
      .where(
        and(
          inArray(funcionarios.id, garcomIds),
          eq(funcionarios.restauranteId, restauranteId),
          eq(funcionarios.ativo, true),
          eq(funcionarios.habilitado, true),
          isNotNull(funcionarios.usuarioId),
        ),
      );
    return [...new Set((await this.semBloqueados(lista)).map((f) => f.usuarioId!))];
  }

  /**
   * Chamado depois de cada mudança de status (e quando nasce um pedido de mesa).
   * `autorId`: conta de quem fez a mudança pelo painel, que não precisa ser avisada dela.
   */
  aoMudarStatus(pedido: Pedido, para: StatusPedido, ator?: Ator, autorId?: string) {
    this.avisos.emitir(pedido.restauranteId, pedido.id, pedido.clienteId);
    this.avisar(pedido, para, ator, autorId).catch((e) => this.logger.warn(`Falha ao notificar: ${e}`));
  }

  private async avisar(pedido: Pedido, para: StatusPedido, ator?: Ator, autorId?: string) {
    const numero = pedido.id.slice(0, 4).toUpperCase();

    // Pedido novo na mesa: o garçom responsável pela mesa recebe o aviso dele, com o que foi pedido.
    if (para === 'recebido' && pedido.modo === 'mesa') {
      await this.avisarPedidoNaMesa(pedido, numero, autorId);
      return;
    }

    // Pedido novo chegou para o restaurante: pago pelo app depois de pago; pagamento na entrega, na hora.
    // Vai para o dono e para todos da equipe que cuidam dos pedidos.
    if (para === 'pago' || para === 'recebido') {
      const equipe = await this.equipe(pedido.restauranteId, 'pedidos');
      // Venda no balcão: quem lançou não precisa ser avisado.
      await this.enviarPara(
        equipe.filter((id) => id !== autorId),
        await this.pedidoNovo(pedido, numero),
      );
      if (pedido.clienteId && pedido.modo !== 'mesa')
        await this.enviarPara([pedido.clienteId], {
          titulo: 'PedeAí',
          corpo:
            para === 'pago'
              ? `Pagamento confirmado! O pedido #${numero} já foi para a cozinha do restaurante.`
              : `Pedido recebido! O pedido #${numero} já foi para a cozinha do restaurante.`,
          dados: { tela: 'pedido', pedidoId: pedido.id },
        });
      return;
    }
    // O pedido foi para a cozinha sozinho, logo que chegou: o aviso de pagamento confirmado ou de pedido recebido já basta.
    if (para === 'aceito' && ator === 'sistema') return;

    // Ficou pronto: avisa quem vai levar. O garçom responsável leva à mesa; o entregador escolhido vem buscar.
    if (para === 'pronto') await this.avisarProntoParaQuemLeva(pedido, numero);

    // Só o próprio entregador marca que saiu, então ele não precisa ser avisado: o cliente fica sabendo quem vai levar.
    let nomeEntregador = '';
    if (para === 'em_rota' && pedido.entregadorId)
      nomeEntregador = (await this.entregador(pedido.entregadorId))?.nome ?? '';

    const cancelouLoja = para === 'cancelado' && ator === 'restaurante';
    const texto = cancelouLoja
      ? (n: string) =>
          `O restaurante cancelou o pedido #${n}.${
            PAGO_PELO_APP.has(pedido.formaPagamento ?? '') ? ' Se você já pagou, o valor volta para você.' : ''
          }`
      : ((pedido.modo === 'retirada' ? NA_RETIRADA[para] : undefined) ?? PARA_O_CLIENTE[para]);
    if (pedido.modo !== 'mesa' && pedido.clienteId && texto) {
      await this.enviarPara([pedido.clienteId], {
        titulo: 'PedeAí',
        corpo: texto(numero, nomeEntregador),
        dados: { tela: 'pedido', pedidoId: pedido.id },
      });
    }
  }

  /**
   * Pedido novo na mesa (pelo QR Code ou lançado pela equipe). O garçom responsável pela mesa recebe um aviso
   * só dele, com os itens, que abre a tela Mesas já nessa mesa. O resto da equipe de pedidos recebe o aviso de
   * pedido novo, menos os outros garçons: a mesa já tem o dela. Mesa sem garçom avisa todos, como antes.
   */
  private async avisarPedidoNaMesa(pedido: Pedido, numero: string, autorId?: string) {
    const mesa = await this.mesaDoPedido(pedido);
    const [garcom] = pedido.garcomId ? await this.contasDosGarcons(pedido.restauranteId, [pedido.garcomId]) : [];
    if (garcom && garcom !== autorId) {
      const itens = await this.db
        .select({ nome: itensPedido.nome, quantidade: itensPedido.quantidade })
        .from(itensPedido)
        .where(eq(itensPedido.pedidoId, pedido.id));
      const lista = itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ');
      await this.enviarPara([garcom], {
        titulo: mesa ? `Pedido novo na sua mesa ${mesa.numero}` : `Pedido novo na sua mesa #${numero}`,
        corpo: `${pedido.nomeCliente ? `${pedido.nomeCliente}: ` : ''}${lista}. Total: ${reais(pedido.totalCentavos)}.`,
        dados: { tela: 'restaurante/mesas', pedidoId: pedido.id, ...(mesa ? { mesaId: mesa.id } : {}) },
      });
    }
    const equipe = (await this.equipe(pedido.restauranteId, 'pedidos', garcom ? 'garcom' : undefined)).filter(
      (id) => id !== garcom && id !== autorId,
    );
    await this.enviarPara(equipe, await this.pedidoNovo(pedido, numero, !!autorId));
  }

  /**
   * O restaurante escolheu (ou trocou) o entregador de um pedido de delivery. Se o pedido já está pronto,
   * avisa o escolhido na hora; se ainda está na cozinha, ele é avisado quando ficar pronto.
   */
  aoEscolherEntregador(pedido: Pedido) {
    this.avisos.emitir(pedido.restauranteId, pedido.id, pedido.clienteId);
    if (pedido.status !== 'pronto' || !pedido.entregadorId) return;
    this.avisarProntoParaQuemLeva(pedido, pedido.id.slice(0, 4).toUpperCase()).catch((e) =>
      this.logger.warn(`Falha ao notificar: ${e}`),
    );
  }

  /**
   * Pedido pronto na cozinha: avisa o garçom responsável (mesa) ou o entregador escolhido (delivery).
   * Pedido de mesa sem garçom (mesas não distribuídas), ou com o garçom fora do horário: avisa todos os garçons.
   */
  private async avisarProntoParaQuemLeva(pedido: Pedido, numero: string) {
    if (pedido.modo === 'mesa') {
      const responsavel = pedido.garcomId
        ? await this.contasDosGarcons(pedido.restauranteId, [pedido.garcomId])
        : [];
      const garcons = responsavel.length ? responsavel : await this.todosOsGarcons(pedido.restauranteId);
      if (!garcons.length) return;
      const mesa = await this.numeroDaMesa(pedido);
      await this.enviarPara(garcons, {
        titulo: mesa ? `Pedido da mesa ${mesa} pronto` : `Pedido #${numero} pronto`,
        corpo: `O pedido #${numero}${pedido.nomeCliente ? ` de ${pedido.nomeCliente}` : ''} está pronto na cozinha. Pode levar${
          mesa ? ` para a mesa ${mesa}` : ' para a mesa'
        }.`,
        dados: { tela: 'restaurante/pedidos', pedidoId: pedido.id },
      });
      return;
    }
    if (pedido.modo === 'delivery' && pedido.entregadorId) {
      const e = await this.entregador(pedido.entregadorId);
      if (!e?.usuarioId) return;
      await this.enviarPara([e.usuarioId], {
        titulo: `Pedido #${numero} pronto para buscar`,
        corpo: `Retire no restaurante e leve para ${pedido.enderecoEntrega ?? 'o endereço do cliente'}.`,
        dados: { tela: 'entregador', pedidoId: pedido.id },
      });
    }
  }

  /** Nome do entregador e a conta dele no app. */
  private async entregador(id: string): Promise<{ nome: string; usuarioId: string | null } | null> {
    const [e] = await this.db
      .select({
        nome: entregadores.nome,
        telefone: entregadores.telefone,
        usuarioId: entregadores.usuarioId,
      })
      .from(entregadores)
      .where(eq(entregadores.id, id));
    if (!e) return null;
    // A tela do entregador reconhece a pessoa pelo celular, então o aviso vai para a conta desse celular.
    const [u] = await this.db.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.telefone, e.telefone));
    return { nome: e.nome, usuarioId: u?.id ?? e.usuarioId };
  }

  private async numeroDaMesa(pedido: Pedido): Promise<string | null> {
    return (await this.mesaDoPedido(pedido))?.numero ?? null;
  }

  private async mesaDoPedido(pedido: Pedido): Promise<{ id: string; numero: string } | null> {
    if (!pedido.contaMesaId) return null;
    const [mesa] = await this.db
      .select({ id: mesas.id, numero: mesas.numero })
      .from(contasMesa)
      .innerJoin(mesas, eq(mesas.id, contasMesa.mesaId))
      .where(eq(contasMesa.id, pedido.contaMesaId));
    return mesa ?? null;
  }

  /** Título e texto do aviso de pedido novo: diz se é delivery, retirada ou de qual mesa. */
  private async pedidoNovo(pedido: Pedido, numero: string, pelaEquipe = false): Promise<MensagemPush> {
    const dados = { tela: 'restaurante/pedidos', pedidoId: pedido.id };
    const total = `Total: ${reais(pedido.totalCentavos)}.`;
    if (pedido.modo === 'mesa') {
      const mesa = await this.numeroDaMesa(pedido);
      return {
        titulo: mesa ? `Pedido novo na mesa ${mesa}` : `Pedido novo na mesa #${numero}`,
        corpo: `${
          pelaEquipe
            ? 'Lançado pela equipe. '
            : pedido.nomeCliente
              ? `${pedido.nomeCliente} pediu pelo QR Code. `
              : 'Pedido feito pelo QR Code. '
        }${total}`,
        dados,
      };
    }
    if (pedido.modo === 'balcao')
      return {
        titulo: `Pedido novo no balcão #${numero}`,
        corpo: `${pedido.nomeCliente ? `${pedido.nomeCliente}. ` : ''}Lançado pela equipe. ${total}`,
        dados,
      };
    const pagamento =
      {
        dinheiro: ' Pagamento em dinheiro.',
        debito: ' Pagamento no débito (levar maquininha).',
        credito_entrega: ' Pagamento no crédito (levar maquininha).',
        pix_entrega: ' Pagamento por Pix na hora.',
        pix: ' Já pago pelo app.',
        cartao: ' Já pago pelo app.',
      }[pedido.formaPagamento as string] ?? '';
    if (pedido.modo === 'retirada')
      return {
        titulo: `Pedido para retirar #${numero}`,
        corpo: `O cliente vai buscar na loja. ${total}${pagamento}`,
        dados,
      };
    return {
      titulo: `Delivery novo #${numero}`,
      corpo: `Para ${pedido.enderecoEntrega ?? 'o endereço do cliente'}. ${total}${pagamento}`,
      dados,
    };
  }

  /** Dono e profissionais habilitados, com conta no app, cuja função dá acesso à área (menos os do cargo `exceto`). */
  private async equipe(restauranteId: string, area: Area, exceto?: Cargo): Promise<string[]> {
    const [loja] = await this.db
      .select({
        donoId: restaurantes.donoId,
        permissoes: restaurantes.permissoesCargos,
        funcoes: restaurantes.funcoes,
      })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId));
    if (!loja) return [];
    const time = await this.db
      .select({
        id: funcionarios.id,
        usuarioId: funcionarios.usuarioId,
        cargo: funcionarios.cargo,
        funcaoId: funcionarios.funcaoId,
        areas: funcionarios.areas,
      })
      .from(funcionarios)
      .where(
        and(
          eq(funcionarios.restauranteId, restauranteId),
          eq(funcionarios.ativo, true),
          eq(funcionarios.habilitado, true),
          isNotNull(funcionarios.usuarioId),
        ),
      );
    const ids = (await this.semBloqueados(time))
      .filter((f) => f.cargo !== exceto)
      .filter((f) =>
        areasDoProfissional(f.cargo as Cargo, f.funcaoId, loja.permissoes, loja.funcoes, f.areas).includes(area),
      )
      .map((f) => f.usuarioId!);
    return [...new Set([loja.donoId, ...ids])];
  }

  /** Tira quem está com o horário bloqueado agora: ele não recebe os avisos da equipe. */
  private async semBloqueados<T extends { id: string }>(lista: T[]): Promise<T[]> {
    const bloqueados = await profissionaisBloqueados(
      this.db,
      lista.map((f) => f.id),
    );
    return lista.filter((f) => !bloqueados.has(f.id));
  }

  private async enviarPara(usuarioIds: string[], mensagem: MensagemPush) {
    if (!usuarioIds.length) return;
    const lista = await this.db
      .select({ token: dispositivos.token })
      .from(dispositivos)
      .where(inArray(dispositivos.usuarioId, usuarioIds));
    if (lista.length)
      await this.push.enviar(
        lista.map((d) => d.token),
        mensagem,
      );
  }
}

const reais = (centavos: number) => `R$ ${(centavos / 100).toFixed(2).replace('.', ',')}`;

const ROTULO_FORMA: Record<string, string> = {
  dinheiro: 'dinheiro',
  debito: 'débito',
  credito: 'crédito',
  pix: 'Pix',
};
