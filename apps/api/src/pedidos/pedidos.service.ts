import {
  ACESSO_COMPLETO,
  type Acesso,
  dadosEscondidos,
  mascararEndereco,
  primeiroNome,
} from '../auth/acesso.js';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type Ator,
  entregaGratis,
  type FormaRecebimento,
  exigeEstorno,
  formatarPreco,
  pagaNaEntrega,
  pagaNoLocal,
  gerarCodigoEntrega,
  podeTransicionar,
  type StatusPedido,
  situacaoDaMesa,
  statusFinal,
  statusInicial,
  TransicaoInvalidaError,
} from '@pedeai/shared';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import QRCode from 'qrcode';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { ComandasService } from '../comandas/comandas.service.js';
import { lerToken } from '../auth/tokens.js';
import { idValido } from '../comum/validar.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { EnderecosService } from '../enderecos/enderecos.service.js';
import { EntregadoresService } from '../entregadores/entregadores.service.js';
import { FiscalService } from '../fiscal/fiscal.service.js';
import { FidelidadeService } from '../fidelidade/fidelidade.service.js';
import { FuncionariosService } from '../funcionarios/funcionarios.service.js';
import { NotificacoesService } from '../notificacoes/notificacoes.service.js';
import {
  contasMesa,
  entregadores,
  funcionarios,
  historicoStatusPedido,
  itensCardapio,
  itensPedido,
  mesas,
  pagamentos,
  pedidos,
  pedidosExcluidos,
  restaurantes,
  usuarios,
} from '../db/schema.js';
import { ContasMercadoPago } from '../pagamentos/contas-mercado-pago.js';
import { formasDaLoja } from '../pagamentos/formas-da-loja.js';
import { AsaasAntigo } from '../pagamentos/gateway-asaas.js';
import {
  COBRANCA_ENCERRA_MS,
  foiDevolvido,
} from '../pagamentos/gateway-mercado-pago.js';
import {
  ErroMercadoPago,
  MercadoPago,
  type PagamentoMercadoPago,
} from '../pagamentos/mercado-pago.js';
import {
  ErroGateway,
  type FormaOnline,
  type FormaPagamento,
  GatewayPagamento,
} from '../pagamentos/gateway.js';
import {
  aplicarBrindes,
  faltaEstoque,
  type ItemSolicitado,
  precificar,
} from './precificar.js';

type Pedido = typeof pedidos.$inferSelect;
type Cobranca = typeof pagamentos.$inferSelect;
/** Situações em que a cobrança ainda pode ser paga. */
const ESPERANDO_PAGAMENTO: Cobranca['status'][] = ['pendente', 'falhou', 'em_analise'];
/** Situação que o cliente vê enquanto o Mercado Pago não aprova. */
const SITUACAO_MERCADO_PAGO: Record<string, 'pendente' | 'falhou' | 'em_analise' | undefined> = {
  pending: 'pendente',
  in_process: 'em_analise',
  authorized: 'em_analise',
  rejected: 'falhou',
  cancelled: 'falhou',
};
/** Pix e saldo da conta entram na hora, e contam como Pix. */
const formaDoMercadoPago = (tipo: string): FormaOnline =>
  ['credit_card', 'debit_card', 'prepaid_card'].includes(tipo) ? 'cartao' : 'pix';
const MINUTO_MS = 60_000;
/** Ids do Mercado Pago vêm como número ou texto. */
const lerNumero = (v: unknown) =>
  (typeof v === 'string' || typeof v === 'number') && /^\d{1,30}$/.test(String(v)) ? String(v) : null;
/** A tela do cliente confere no Mercado Pago no máximo a cada 4 segundos. */
const CONFERIR_A_CADA_MS = 4000;
type Transacao = Parameters<Parameters<Db['transaction']>[0]>[0];
const FINAIS: StatusPedido[] = ['recusado', 'entregue', 'servido', 'cancelado'];
/** Brasília (UTC−3, sem horário de verão). */
const FUSO_BRASILIA_MS = 3 * 60 * 60 * 1000;
/** Dia de Brasília (AAAA-MM-DD) de um instante. */
export function diaDeBrasilia(instante: Date): string {
  return new Date(instante.getTime() - FUSO_BRASILIA_MS)
    .toISOString()
    .slice(0, 10);
}

/** Avisos do Asaas sobre o cartão do cliente que não terminam o pagamento. */
const SITUACAO_DO_CARTAO: Record<string, 'falhou' | 'em_analise' | undefined> = {
  PAYMENT_CREDIT_CARD_CAPTURE_REFUSED: 'falhou',
  PAYMENT_REPROVED_BY_RISK_ANALYSIS: 'falhou',
  PAYMENT_AWAITING_RISK_ANALYSIS: 'em_analise',
};

/** Número curto do pedido, como aparece para o cliente e no painel. */
const numeroDoPedido = (id: string) => id.slice(0, 4).toUpperCase();

/** "2x X-Burguer, 1x Suco". */
const textoDosItens = (itens: { nome: string; quantidade: number }[]) =>
  itens.map((i) => `${i.quantidade}x ${i.nome}`).join(', ');

/** Unidades por produto, sempre na mesma ordem: dois pedidos ao mesmo tempo não travam um ao outro no banco. */
function somarPorItem(linhas: { itemId: string | null; quantidade: number }[]): [string, number][] {
  const soma = new Map<string, number>();
  for (const l of linhas) if (l.itemId) soma.set(l.itemId, (soma.get(l.itemId) ?? 0) + l.quantidade);
  return [...soma].sort(([a], [b]) => a.localeCompare(b));
}

@Injectable()
export class PedidosService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly cardapio: CardapioService,
    private readonly gateway: GatewayPagamento,
    private readonly mp: MercadoPago,
    private readonly contas: ContasMercadoPago,
    @Inject(AsaasAntigo) private readonly asaas: AsaasAntigo | null,
    private readonly entregadoresService: EntregadoresService,
    private readonly notificacoes: NotificacoesService,
    private readonly funcionariosService: FuncionariosService,
    private readonly fidelidade: FidelidadeService,
    private readonly enderecos: EnderecosService,
    private readonly comandas: ComandasService,
    private readonly fiscal: FiscalService,
  ) {}

  // ---------- Criação ----------

  /** Sem ponto no mapa, procura o endereço digitado no Google só para medir a distância da entrega. */
  private async pontoDaEntrega(
    loja: { latitude: number | null; cidade: string; uf: string },
    endereco: string | null,
    ponto: { latitude: number; longitude: number } | null,
  ): Promise<{ latitude: number; longitude: number } | null> {
    if (ponto || loja.latitude === null || !endereco) return ponto;
    return this.enderecos.pontoDoEndereco(
      endereco.toLowerCase().includes(loja.cidade.toLowerCase())
        ? endereco
        : `${endereco}, ${loja.cidade} - ${loja.uf}`,
    );
  }

  /**
   * Taxa de entrega no endereço do cliente, antes de fechar o pedido: o carrinho avisa logo se o endereço
   * (digitado, escolhido no mapa ou o salvo no cadastro) fica fora da área que o restaurante atende.
   * Mesmo cálculo de criarDelivery; fora do raio, responde 409 com a distância.
   */
  async cotarEntrega(
    cliente: Usuario,
    dados: {
      restauranteId: string;
      endereco: string | null;
      ponto: { latitude: number; longitude: number } | null;
      usarEnderecoSalvo?: boolean;
    },
  ): Promise<{ taxaEntregaCentavos: number; distanciaMetros: number | null }> {
    let { endereco, ponto } = dados;
    if (dados.usarEnderecoSalvo) {
      endereco = cliente.endereco ?? null;
      ponto =
        cliente.latitude != null && cliente.longitude != null
          ? { latitude: cliente.latitude, longitude: cliente.longitude }
          : null;
    }
    if (!endereco && !ponto)
      throw new BadRequestException('Informe o endereço de entrega.');
    const loja = await this.cardapio.lojaVisivel(dados.restauranteId);
    return this.cardapio.taxaEntrega(
      loja,
      await this.pontoDaEntrega(loja, endereco, ponto),
    );
  }

  /**
   * Pedido de delivery ou retirada: calcula o preço e, se for pago pelo app, cria a cobrança e espera o
   * pagamento. Dinheiro e débito são pagos na entrega: o pedido chega ao restaurante na hora.
   */
  async criarDelivery(
    cliente: Usuario,
    dados: {
      restauranteId: string;
      itens: ItemSolicitado[];
      /** Retirar na loja: sem endereço e sem taxa de entrega. */
      retirada?: boolean;
      endereco: string | null;
      /** Apartamento, bloco, referência. */
      complemento?: string | null;
      /** Ponto exato escolhido no mapa. */
      ponto?: { latitude: number; longitude: number } | null;
      /** Nome completo do cliente; fica salvo no cadastro dele. */
      nome?: string;
      formaPagamento: FormaPagamento;
      /** Só para dinheiro: o valor da nota com que o cliente vai pagar. */
      trocoParaCentavos?: number | null;
      observacao?: string;
      /** Entregar no endereço do cadastro (o app só o vê mascarado quando o cliente entrou só com o celular). */
      usarEnderecoSalvo?: boolean;
      /** O cliente não está em casa: entrega onde ele está agora, sem trocar o endereço salvo no cadastro. */
      foraDeCasa?: boolean;
      /** Produtos em que o cliente escolheu usar o brinde de fidelidade; sem a lista, usa todos. */
      usarBrindes?: string[];
      /** CPF para a nota fiscal, nas lojas que emitem. */
      cpf?: string;
    },
    acesso: Acesso = ACESSO_COMPLETO,
  ) {
    const escondido = dadosEscondidos(acesso, cliente);
    if (dados.usarEnderecoSalvo && !dados.retirada) {
      if (!cliente.endereco)
        throw new BadRequestException('Informe o endereço de entrega.');
      dados = {
        ...dados,
        endereco: cliente.endereco,
        complemento: dados.complemento ?? cliente.complemento,
        ponto:
          cliente.latitude != null && cliente.longitude != null
            ? { latitude: cliente.latitude, longitude: cliente.longitude }
            : null,
      };
    }
    const loja = await this.cardapio.lojaVisivel(dados.restauranteId);
    if (!loja.aberto)
      throw new ConflictException('O restaurante está fechado agora.');
    const retirada = !!dados.retirada;
    if (retirada && !loja.aceitaRetirada)
      throw new ConflictException(
        'Este restaurante não está aceitando retirada na loja.',
      );
    // Na retirada o pagamento é só por Pix ou cartão (pelo app ou na loja), sem dinheiro.
    if (retirada && dados.formaPagamento === 'dinheiro')
      throw new BadRequestException(
        'Na retirada na loja o pagamento é por Pix ou cartão.',
      );
    if (!retirada && !loja.aceitaDelivery)
      throw new ConflictException(
        'Este restaurante não está fazendo entregas.',
      );
    if (!retirada && !dados.endereco)
      throw new BadRequestException('Informe o endereço de entrega.');
    const modo = retirada ? 'retirada' : 'delivery';
    const pontoEntrega = retirada
      ? null
      : await this.pontoDaEntrega(loja, dados.endereco, dados.ponto ?? null);
    const {
      taxaEntregaCentavos: taxaCalculada,
      distanciaMetros: distanciaEntregaMetros,
    } = retirada
      ? { taxaEntregaCentavos: 0, distanciaMetros: null }
      : this.cardapio.taxaEntrega(loja, pontoEntrega);

    const doCardapio = await this.itensDoCardapio(loja.id);
    // Programa de fidelidade: o cliente escolhe no carrinho em quais produtos usa o brinde agora.
    const ganhos = await this.fidelidade.disponiveis(loja.id, cliente.id);
    const escolhidos = dados.usarBrindes
      ? new Map(
          [...ganhos].filter(([itemId]) => dados.usarBrindes!.includes(itemId)),
        )
      : ganhos;
    const { linhas, subtotalCentavos } = aplicarBrindes(
      precificar(dados.itens, doCardapio).linhas,
      doCardapio,
      escolhidos,
    );
    // Entrega grátis a partir do valor mínimo que a loja escolheu (conta o valor dos produtos, já com os brindes).
    const taxaEntregaCentavos = entregaGratis(
      subtotalCentavos,
      loja.entregaGratisAcimaCentavos,
    )
      ? 0
      : taxaCalculada;
    const totalCentavos = subtotalCentavos + taxaEntregaCentavos;
    // Pedido que ficou de graça com os brindes (retirada, sem adicionais): não há o que cobrar pelo app.
    const naEntrega =
      pagaNaEntrega(dados.formaPagamento) || totalCentavos === 0;
    // Pago pelo app: o dinheiro vai para a conta do restaurante, então a loja precisa ter uma.
    const formas = formasDaLoja(loja, this.gateway);
    if (!formas.online && !formas.naEntrega && totalCentavos > 0)
      throw new ConflictException(
        'Este restaurante ainda não escolheu como receber o pagamento. Fale com ele para fazer o pedido.',
      );
    if (naEntrega && !formas.naEntrega && totalCentavos > 0)
      throw new ConflictException(
        'Este restaurante só recebe pelo app. Escolha Pix ou cartão pelo app.',
      );
    if (!naEntrega && !formas.online)
      throw new ConflictException(
        'Este restaurante não está recebendo pagamento pelo app. Escolha pagar na entrega.',
      );
    const troco =
      dados.formaPagamento === 'dinheiro'
        ? (dados.trocoParaCentavos ?? null)
        : null;
    if (troco !== null && troco < totalCentavos) {
      throw new BadRequestException(
        `O troco deve ser para um valor maior que o total (${formatarPreco(totalCentavos)}).`,
      );
    }
    // O endereço leva a cidade da loja, para o mapa do entregador achar o lugar certo.
    const endereco =
      retirada || !dados.endereco
        ? null
        : dados.endereco.toLowerCase().includes(loja.cidade.toLowerCase())
          ? dados.endereco
          : `${dados.endereco}, ${loja.cidade} - ${loja.uf}`;

    if (dados.nome !== undefined && dados.nome.length < 3)
      throw new BadRequestException('Informe seu nome completo.');
    const ponto = retirada ? null : (dados.ponto ?? null);
    const complemento = retirada ? null : dados.complemento?.trim() || null;
    // Loja que emite nota: na entrega, a Sefaz exige o CPF. O salvo só vale para quem entrou com senha.
    const emiteNota = await this.fiscal.ativa(loja.id);
    const cpfNota = emiteNota ? (dados.cpf ?? (escondido ? null : cliente.cpf)) : null;
    if (emiteNota && !retirada && !cpfNota)
      throw new BadRequestException(
        'Este restaurante emite nota fiscal, e na entrega ela precisa do seu CPF. Informe o CPF para fechar o pedido.',
      );

    const pedido = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .insert(pedidos)
        .values({
          restauranteId: loja.id,
          clienteId: cliente.id,
          modo,
          status: naEntrega
            ? 'recebido'
            : statusInicial(modo, dados.formaPagamento),
          nomeCliente: dados.nome ?? cliente.nome,
          cpfNota,
          telefoneCliente: cliente.telefone,
          enderecoEntrega: endereco,
          complementoEntrega: complemento,
          latitudeEntrega: ponto?.latitude ?? null,
          longitudeEntrega: ponto?.longitude ?? null,
          formaPagamento: dados.formaPagamento,
          trocoParaCentavos: troco,
          codigoEntrega: retirada ? null : gerarCodigoEntrega(),
          taxaEntregaCentavos,
          distanciaEntregaMetros,
          subtotalCentavos,
          totalCentavos,
          observacao: dados.observacao ?? null,
        })
        .returning();
      await tx
        .insert(itensPedido)
        .values(linhas.map((l) => ({ ...l, pedidoId: p.id })));
      await tx.insert(historicoStatusPedido).values({
        pedidoId: p.id,
        para: p.status,
        ator: 'cliente',
        usuarioId: cliente.id,
      });
      // Pago na entrega: o pedido já chega ao restaurante, com a comanda para o caixa.
      // Pago pelo app: a comanda abre quando o pagamento for confirmado.
      if (p.status !== 'aguardando_pagamento') {
        await this.comandas.abrir(tx, p);
        await this.baixarEstoque(tx, p.id);
      }
      // O cadastro do cliente guarda o nome e o último endereço: no próximo pedido, já vem preenchido.
      // Só com o celular, o pedido não troca o que já estava salvo (só completa o que faltava).
      // Fora de casa, o endereço é só deste pedido: o da casa continua salvo.
      const cadastro = {
        ...(dados.nome && !escondido ? { nome: dados.nome } : {}),
        ...(emiteNota && dados.cpf && !escondido ? { cpf: dados.cpf } : {}),
        ...(retirada ||
        !dados.endereco ||
        dados.usarEnderecoSalvo ||
        dados.foraDeCasa ||
        (escondido && cliente.endereco)
          ? {}
          : {
              endereco: dados.endereco,
              complemento,
              latitude: ponto?.latitude ?? null,
              longitude: ponto?.longitude ?? null,
            }),
      };
      if (Object.keys(cadastro).length)
        await tx
          .update(usuarios)
          .set(cadastro)
          .where(eq(usuarios.id, cliente.id));
      return p;
    });

    if (naEntrega) {
      this.notificacoes.aoMudarStatus(pedido, 'recebido');
      // Vai direto para a cozinha: o restaurante não precisa aceitar (se não puder fazer, cancela).
      await this.mudarStatus(pedido, 'aceito', 'sistema');
      return { ...(await this.detalhe(pedido.id)), pagamento: null };
    }

    const forma = dados.formaPagamento as 'pix' | 'cartao';
    let cobranca;
    try {
      cobranca = await this.gateway.criarCobranca({
        pedidoId: pedido.id,
        valorCentavos: totalCentavos,
        forma,
        restaurante: { id: loja.id, nome: loja.nome },
        nomePagador: dados.nome && !escondido ? dados.nome : cliente.nome,
      });
    } catch (e) {
      // Sem cobrança, o pedido não tem como ser pago: cancela para não ficar preso esperando.
      await this.mudarStatus(pedido, 'cancelado', 'sistema');
      if (e instanceof ErroGateway)
        throw new ServiceUnavailableException(e.message);
      throw e;
    }
    const [pagamento] = await this.db
      .insert(pagamentos)
      .values({
        pedidoId: pedido.id,
        forma,
        valorCentavos: totalCentavos,
        gateway: this.gateway.nome,
        gatewayId: cobranca.gatewayId,
        pixCopiaECola: cobranca.pixCopiaECola ?? null,
        urlPagamento: cobranca.urlPagamento ?? null,
      })
      .returning();
    await this.db
      .update(pedidos)
      .set({ pagamentoGatewayId: cobranca.gatewayId })
      .where(eq(pedidos.id, pedido.id));

    return {
      ...(await this.detalhe(pedido.id)),
      pagamento: this.resumoPagamento(pagamento),
    };
  }

  /** Pedido feito pelo QR Code da mesa: vai direto para a cozinha; paga-se no caixa ou na maquininha. */
  /**
   * Quem pede na mesa não precisa de login. Se mandar o token de uma sessão válida, o pedido fica ligado a ele.
   * Token inválido ou vencido não impede o pedido: só não liga.
   */
  async clienteDoToken(
    authorization: string | undefined,
  ): Promise<string | null> {
    const [tipo, token] = (authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) return null;
    const lido = await lerToken(token, this.config.jwtSecret);
    if (!lido) return null;
    const [u] = await this.db
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(and(eq(usuarios.id, lido.id), isNull(usuarios.excluidoEm)))
      .limit(1);
    return u?.id ?? null;
  }

  async criarNaMesa(
    codigoQr: string,
    dados: { itens: ItemSolicitado[]; nome?: string; observacao?: string },
    clienteId: string | null = null,
  ) {
    const { mesa, loja } = await this.mesaPorCodigo(codigoQr);
    this.exigirAtendimentoNasMesas(loja);
    if (loja.cardapioMesa === 'manual')
      throw new ConflictException(
        'Nesta mesa o pedido é feito com o garçom. Chame o atendente.',
      );
    if (!loja.aberto)
      throw new ConflictException(
        'O restaurante não está recebendo pedidos agora.',
      );
    return this.lancarNaMesa(mesa, loja, dados, { clienteId, ator: 'cliente' });
  }

  /**
   * O garçom ou o atendente lança, pelo painel, o pedido que anotou na mesa (cardápio manual, ou um cliente
   * que preferiu pedir ao garçom). Entra na conta aberta da mesa como os pedidos feitos pelo QR Code.
   */
  async lancarPelaEquipe(
    restauranteId: string,
    mesaId: string,
    dados: { itens: ItemSolicitado[]; nome?: string; observacao?: string },
    usuarioId: string,
  ) {
    const mesa = await this.mesaDoRestaurante(restauranteId, mesaId);
    const loja = await this.cardapio.lojaVisivel(restauranteId);
    this.exigirAtendimentoNasMesas(loja);
    return this.lancarNaMesa(mesa, loja, dados, {
      clienteId: null,
      ator: 'restaurante',
      usuarioId,
    });
  }

  /**
   * Venda no balcão: a equipe lança o pedido de quem está na loja, sem mesa. Abre a comanda para o caixa receber e
   * vai para a cozinha, ou já nasce entregue quando o cliente levou o produto na hora.
   */
  async lancarNoBalcao(
    restauranteId: string,
    dados: { itens: ItemSolicitado[]; nome?: string; observacao?: string; entregue: boolean },
    usuarioId: string,
  ) {
    const loja = await this.cardapio.lojaVisivel(restauranteId);
    if (!loja.atendeBalcao)
      throw new ConflictException('Ligue "Balcão e delivery" em Minha loja para lançar vendas no balcão.');
    const { linhas, subtotalCentavos } = precificar(dados.itens, await this.itensDoCardapio(loja.id));
    const pedido = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .insert(pedidos)
        .values({
          restauranteId: loja.id,
          modo: 'balcao',
          status: dados.entregue ? 'entregue' : statusInicial('balcao'),
          nomeCliente: dados.nome ?? null,
          subtotalCentavos,
          totalCentavos: subtotalCentavos,
          observacao: dados.observacao ?? null,
        })
        .returning();
      await tx.insert(itensPedido).values(linhas.map((l) => ({ ...l, pedidoId: p.id })));
      await tx
        .insert(historicoStatusPedido)
        .values({ pedidoId: p.id, para: p.status, ator: 'restaurante', usuarioId });
      await this.comandas.abrir(tx, p);
      await this.baixarEstoque(tx, p.id);
      return p;
    });
    if (dados.entregue) this.notificacoes.aoMudarPedido(pedido);
    else {
      this.notificacoes.aoMudarStatus(pedido, 'recebido', 'restaurante', usuarioId);
      await this.mudarStatus(pedido, 'aceito', 'sistema');
    }
    return {
      ...(await this.detalhe(pedido.id)),
      comanda: (await this.comandas.dosPedidos([pedido.id])).get(pedido.id) ?? null,
    };
  }

  private exigirAtendimentoNasMesas(loja: typeof restaurantes.$inferSelect) {
    if (!loja.atendeMesas)
      throw new ConflictException('O restaurante não está atendendo nas mesas no momento.');
  }

  private async lancarNaMesa(
    mesa: typeof mesas.$inferSelect,
    loja: typeof restaurantes.$inferSelect,
    dados: { itens: ItemSolicitado[]; nome?: string; observacao?: string },
    origem: {
      clienteId: string | null;
      ator: 'cliente' | 'restaurante';
      usuarioId?: string;
    },
  ) {
    const { linhas, subtotalCentavos } = precificar(
      dados.itens,
      await this.itensDoCardapio(loja.id),
    );
    // Sem mesas distribuídas, a mesa não tem garçom fixo: todos atendem, e o pedido nasce sem garçom.
    const garcom = loja.distribuirMesas ? await this.garcomDaMesa(loja.id, mesa.garcomId) : null;
    const comissao = loja.comissaoGarcons
      ? (garcom?.comissaoPontosBase ?? null)
      : null;

    const pedido = await this.db.transaction(async (tx) => {
      let [conta] = await tx
        .select()
        .from(contasMesa)
        .where(and(eq(contasMesa.mesaId, mesa.id), isNull(contasMesa.pagaEm)))
        .limit(1);
      if (!conta)
        [conta] = await tx
          .insert(contasMesa)
          .values({ mesaId: mesa.id })
          .returning();
      // Pediu mais depois de pedir para fechar: a comanda volta a ficar aberta para consumo.
      else if (conta.fechamentoPedidoEm)
        await tx
          .update(contasMesa)
          .set({ fechamentoPedidoEm: null, formaPreferida: null })
          .where(eq(contasMesa.id, conta.id));

      const [p] = await tx
        .insert(pedidos)
        .values({
          restauranteId: loja.id,
          modo: 'mesa',
          status: statusInicial('mesa'),
          contaMesaId: conta.id,
          // Cliente logado no app: o pedido da mesa entra em Meus pedidos, na fidelidade e em Clientes da loja.
          clienteId: origem.clienteId,
          nomeCliente: dados.nome ?? null,
          garcomId: garcom?.id ?? null,
          comissaoPontosBase: comissao,
          subtotalCentavos,
          totalCentavos: subtotalCentavos,
          observacao: dados.observacao ?? null,
        })
        .returning();
      await tx
        .insert(itensPedido)
        .values(linhas.map((l) => ({ ...l, pedidoId: p.id })));
      await tx.insert(historicoStatusPedido).values({
        pedidoId: p.id,
        para: p.status,
        ator: origem.ator,
        usuarioId: origem.usuarioId ?? null,
      });
      await this.comandas.abrir(tx, p);
      await this.baixarEstoque(tx, p.id);
      return p;
    });
    // Quem lançou o pedido pelo painel não precisa ser avisado do que acabou de lançar.
    this.notificacoes.aoMudarStatus(pedido, 'recebido', origem.ator, origem.usuarioId);
    // Vai direto para a cozinha: o restaurante não precisa aceitar.
    await this.mudarStatus(pedido, 'aceito', 'sistema');
    return this.detalhe(pedido.id);
  }

  // ---------- Estoque ----------

  /**
   * Tira do estoque as unidades do pedido (só dos produtos com controle de estoque). Dois clientes pedindo a última
   * unidade ao mesmo tempo: só o primeiro leva, e o outro pedido nem é criado. `jaPago` é o pedido que o cliente
   * acabou de pagar pelo app: entra mesmo que o estoque tenha acabado nesse meio-tempo, e o estoque fica negativo
   * para o restaurante ver.
   */
  private async baixarEstoque(tx: Transacao, pedidoId: string, jaPago = false) {
    const linhas = await tx
      .select({ id: itensPedido.id, itemId: itensPedido.itemId, quantidade: itensPedido.quantidade })
      .from(itensPedido)
      .where(and(eq(itensPedido.pedidoId, pedidoId), eq(itensPedido.estoqueBaixado, false)));
    for (const [itemId, quantidade] of somarPorItem(linhas)) {
      const [baixado] = await tx
        .update(itensCardapio)
        .set({ estoque: sql`${itensCardapio.estoque} - ${quantidade}` })
        .where(
          and(
            eq(itensCardapio.id, itemId),
            isNotNull(itensCardapio.estoque),
            ...(jaPago ? [] : [gte(itensCardapio.estoque, quantidade)]),
          ),
        )
        .returning({ id: itensCardapio.id });
      if (!baixado) {
        const [item] = await tx
          .select({ nome: itensCardapio.nome, estoque: itensCardapio.estoque })
          .from(itensCardapio)
          .where(eq(itensCardapio.id, itemId));
        if (item && item.estoque !== null) throw new ConflictException(faltaEstoque(item.nome, item.estoque));
        continue; // produto sem controle de estoque
      }
      await tx
        .update(itensPedido)
        .set({ estoqueBaixado: true })
        .where(and(eq(itensPedido.pedidoId, pedidoId), eq(itensPedido.itemId, itemId)));
    }
  }

  /** Pedido recusado, cancelado ou excluído: as unidades que ele tirou voltam para o estoque, uma vez só. */
  private async devolverEstoque(tx: Transacao, pedidoId: string) {
    const linhas = await tx
      .update(itensPedido)
      .set({ estoqueBaixado: false })
      .where(and(eq(itensPedido.pedidoId, pedidoId), eq(itensPedido.estoqueBaixado, true)))
      .returning({ itemId: itensPedido.itemId, quantidade: itensPedido.quantidade });
    for (const [itemId, quantidade] of somarPorItem(linhas)) {
      await tx
        .update(itensCardapio)
        .set({ estoque: sql`${itensCardapio.estoque} + ${quantidade}` })
        .where(and(eq(itensCardapio.id, itemId), isNotNull(itensCardapio.estoque)));
    }
  }

  // ---------- Pagamento ----------

  /** Chamado pelo webhook do gateway (ou pelo simulador) quando a cobrança é paga. */
  async confirmarPagamento(
    gateway: string,
    gatewayId: string,
    /** O que só se sabe depois de pago: o pagamento dentro da cobrança e se foi Pix ou cartão. */
    pagamentoAprovado: { gatewayPagamentoId?: string; forma?: FormaOnline } = {},
  ) {
    const [pagamento] = await this.db
      .select()
      .from(pagamentos)
      .where(
        and(
          eq(pagamentos.gateway, gateway),
          eq(pagamentos.gatewayId, gatewayId),
        ),
      )
      .limit(1);
    if (!pagamento) throw new NotFoundException('Pagamento não encontrado.');
    // Só o primeiro aviso segue: os repetidos (webhook, tela do cliente e conferência ao mesmo tempo) param aqui.
    const [pago] = await this.db
      .update(pagamentos)
      .set({ status: 'paga', pagoEm: new Date(), ...pagamentoAprovado })
      .where(
        and(
          eq(pagamentos.id, pagamento.id),
          inArray(pagamentos.status, ESPERANDO_PAGAMENTO),
        ),
      )
      .returning();
    if (pago) await this.seguirPago(pago);
    return this.detalhe(pagamento.pedidoId);
  }

  /** Pedido pago pelo app vai direto para a cozinha; se já foi cancelado, o dinheiro volta. */
  private async seguirPago(pagamento: Cobranca) {
    let pedido = await this.buscar(pagamento.pedidoId);
    if (pagamento.forma !== pedido.formaPagamento)
      await this.db
        .update(pedidos)
        .set({ formaPagamento: pagamento.forma })
        .where(eq(pedidos.id, pedido.id));
    if (pedido.status === 'aguardando_pagamento') {
      try {
        const pago = await this.mudarStatus(pedido, 'pago', 'sistema');
        // O restaurante não precisa aceitar (se não puder fazer, cancela com estorno).
        await this.mudarStatus(pago, 'aceito', 'sistema');
        return;
      } catch (e) {
        if (!(e instanceof ConflictException)) throw e;
        // O cliente cancelou no mesmo instante: devolve abaixo.
        pedido = await this.buscar(pagamento.pedidoId);
      }
    }
    if (pedido.status === 'cancelado' || pedido.status === 'recusado')
      await this.devolverPagamento(pagamento);
  }

  /**
   * Devolve um pagamento feito pelo app. Se o gateway não concluir (ex.: loja sem saldo), fica pendente com o motivo,
   * aparece para o dono em Minha loja > Pagamentos, e a conferência tenta de novo sozinha.
   */
  private async devolverPagamento(p: Cobranca) {
    const [devendo] = await this.db
      .update(pagamentos)
      .set({ status: 'estorno_pendente', estornoTentadoEm: new Date() })
      .where(
        and(
          eq(pagamentos.id, p.id),
          inArray(pagamentos.status, ['paga', 'estorno_pendente']),
        ),
      )
      .returning();
    if (!devendo) return;
    try {
      if (p.gateway === this.gateway.nome) {
        const { restauranteId } = await this.buscar(p.pedidoId);
        await this.gateway.estornar({
          id: p.id,
          restauranteId,
          gatewayId: p.gatewayId,
          gatewayPagamentoId: p.gatewayPagamentoId,
          valorCentavos: p.valorCentavos,
          tentativas: devendo.estornoTentativas,
        });
      } else if (p.gateway === 'asaas') {
        if (!this.asaas)
          throw new ErroGateway('Faltam as chaves do Asaas para devolver.');
        await this.asaas.estornar(p.gatewayId, p.valorCentavos);
      }
      await this.db
        .update(pagamentos)
        .set({ status: 'estornada', estornoErro: null })
        .where(eq(pagamentos.id, p.id));
    } catch (e) {
      if (!(e instanceof ErroGateway)) throw e;
      this.logger.warn(`Estorno pendente do pedido ${p.pedidoId}: ${e.message}`);
      await this.db
        .update(pagamentos)
        .set({
          estornoErro: e.message,
          estornoTentativas: devendo.estornoTentativas + (e.recusado ? 1 : 0),
        })
        .where(eq(pagamentos.id, p.id));
    }
  }

  async pagamentoPorId(id: string) {
    if (!idValido(id)) throw new NotFoundException('Pagamento não encontrado.');
    const [p] = await this.db
      .select()
      .from(pagamentos)
      .where(eq(pagamentos.id, id))
      .limit(1);
    if (!p) throw new NotFoundException('Pagamento não encontrado.');
    return p;
  }

  // ---------- Status ----------

  /** Restaurante avança o pedido (aceitar, recusar, em preparo, pronto, servido, cancelar). */
  async mudarStatusComoRestaurante(
    restauranteId: string,
    pedidoId: string,
    para: StatusPedido,
    usuarioId: string,
    extras: {
      entregadorId?: string;
      codigoEntrega?: string;
      /** Obrigatório para recusar ou cancelar. */
      motivo?: string;
    } = {},
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.restauranteId !== restauranteId)
      throw new NotFoundException('Pedido não encontrado.');
    // "Saiu para entrega" é só do entregador, pelo app dele.
    if (para === 'em_rota')
      throw new ForbiddenException(
        'Só o entregador marca que o pedido saiu para entrega, pelo app dele.',
      );
    if (para === 'entregue' && pedido.status === 'em_rota')
      conferirCodigo(pedido, extras.codigoEntrega);
    await this.mudarStatus(pedido, para, 'restaurante', usuarioId, {}, extras.motivo);
    return this.detalhe(pedido.id);
  }

  /**
   * Apaga de vez um pedido, com a comanda, os itens, o histórico e a cobrança dele. Fica só um resumo na lista de
   * cancelados e excluídos, com o motivo e quem excluiu. É do dono ou de quem ele liberou (área "excluir").
   * Pedido pago pelo app e ainda não estornado não pode ser apagado: cancele antes, para o cliente receber o estorno.
   */
  async excluirComoRestaurante(restauranteId: string, pedidoId: string, motivo: string, usuarioId: string) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.restauranteId !== restauranteId)
      throw new NotFoundException('Pedido não encontrado.');
    // Pedido que já chegou ao cliente (entregue, retirado ou servido na mesa) fica no caixa e nos relatórios.
    // A venda do balcão que nasce entregue ainda pode sair enquanto o caixa não recebeu (ex.: item lançado errado).
    const comanda = (await this.comandas.dosPedidos([pedido.id])).get(pedido.id);
    const balcaoSemReceber = pedido.modo === 'balcao' && comanda?.situacao === 'aberta';
    if ((pedido.status === 'entregue' || pedido.status === 'servido') && !balcaoSemReceber)
      throw new ConflictException(
        'Pedido pago e já entregue não pode ser excluído.',
      );
    const [pago] = await this.db
      .select({ id: pagamentos.id })
      .from(pagamentos)
      .where(
        and(
          eq(pagamentos.pedidoId, pedido.id),
          inArray(pagamentos.status, ['paga', 'estorno_pendente']),
        ),
      )
      .limit(1);
    if (pago) {
      throw new ConflictException(
        'Este pedido foi pago pelo app. Cancele o pedido antes, para o cliente receber o estorno, e depois exclua.',
      );
    }
    await this.fiscal.exigirSemNota(pedido.id);
    // Comanda, itens, histórico e cobrança saem junto (on delete cascade).
    const itens = await this.db
      .select({ nome: itensPedido.nome, quantidade: itensPedido.quantidade })
      .from(itensPedido)
      .where(eq(itensPedido.pedidoId, pedido.id));
    await this.db.transaction(async (tx) => {
      await this.devolverEstoque(tx, pedido.id);
      const [apagado] = await tx.delete(pedidos).where(eq(pedidos.id, pedido.id)).returning({ id: pedidos.id });
      if (!apagado) throw new NotFoundException('Pedido não encontrado.');
      await tx.insert(pedidosExcluidos).values({
        restauranteId,
        numero: numeroDoPedido(pedido.id),
        comandaNumero: comanda?.numero ?? null,
        modo: pedido.modo,
        status: pedido.status,
        totalCentavos: pedido.totalCentavos,
        itensTexto: textoDosItens(itens),
        motivo,
        usuarioId,
        pedidoCriadoEm: pedido.criadoEm,
      });
    });
    this.notificacoes.aoMudarPedido(pedido);
  }

  /**
   * Pedidos recusados, cancelados e excluídos nos últimos `dias`, do mais recente para o mais antigo: o que foi, o
   * motivo, quem fez e quando. Pagamento pelo app que não foi concluído não entra (o pedido não chegou à loja).
   */
  async canceladosEExcluidos(restauranteId: string, dias: number) {
    const desde = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
    const [cancelados, excluidos] = await Promise.all([
      this.db
        .select({ h: historicoStatusPedido, pedido: pedidos, quem: usuarios.nome })
        .from(historicoStatusPedido)
        .innerJoin(pedidos, eq(pedidos.id, historicoStatusPedido.pedidoId))
        .leftJoin(usuarios, eq(usuarios.id, historicoStatusPedido.usuarioId))
        .where(
          and(
            eq(pedidos.restauranteId, restauranteId),
            inArray(historicoStatusPedido.para, ['recusado', 'cancelado']),
            ne(historicoStatusPedido.de, 'aguardando_pagamento'),
            gte(historicoStatusPedido.criadoEm, desde),
          ),
        )
        .orderBy(desc(historicoStatusPedido.criadoEm))
        .limit(200),
      this.db
        .select({ e: pedidosExcluidos, quem: usuarios.nome })
        .from(pedidosExcluidos)
        .leftJoin(usuarios, eq(usuarios.id, pedidosExcluidos.usuarioId))
        .where(and(eq(pedidosExcluidos.restauranteId, restauranteId), gte(pedidosExcluidos.criadoEm, desde)))
        .orderBy(desc(pedidosExcluidos.criadoEm))
        .limit(200),
    ]);
    const ids = cancelados.map((c) => c.pedido.id);
    const [itens, comandas] = await Promise.all([
      ids.length ? this.db.select().from(itensPedido).where(inArray(itensPedido.pedidoId, ids)) : [],
      this.comandas.dosPedidos(ids),
    ]);
    return [
      ...cancelados.map(({ h, pedido, quem }) => ({
        id: h.id,
        tipo: h.para as 'recusado' | 'cancelado',
        numero: numeroDoPedido(pedido.id),
        comandaNumero: comandas.get(pedido.id)?.numero ?? null,
        modo: pedido.modo,
        totalCentavos: pedido.totalCentavos,
        itens: textoDosItens(itens.filter((i) => i.pedidoId === pedido.id)),
        motivo: h.motivo,
        quem: h.ator === 'cliente' ? 'Cliente' : h.ator === 'sistema' ? 'PedeAí' : (quem ?? null),
        em: h.criadoEm,
        pedidoCriadoEm: pedido.criadoEm,
      })),
      ...excluidos.map(({ e, quem }) => ({
        id: e.id,
        tipo: 'excluido' as const,
        numero: e.numero,
        comandaNumero: e.comandaNumero,
        modo: e.modo,
        totalCentavos: e.totalCentavos,
        itens: e.itensTexto,
        motivo: e.motivo as string | null,
        quem,
        em: e.criadoEm,
        pedidoCriadoEm: e.pedidoCriadoEm,
      })),
    ].sort((a, b) => b.em.getTime() - a.em.getTime());
  }

  /** Cliente só pode cancelar enquanto não pagou. */
  async cancelarComoCliente(
    cliente: Usuario,
    pedidoId: string,
    acesso: Acesso = ACESSO_COMPLETO,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.clienteId !== cliente.id)
      throw new NotFoundException('Pedido não encontrado.');
    if (this.antigoParaSessao(pedido, cliente, acesso)) {
      throw new ForbiddenException(
        'Para cancelar este pedido, entre com o código por SMS ou com a senha.',
      );
    }
    await this.mudarStatus(pedido, 'cancelado', 'cliente', cliente.id);
    return this.detalhe(pedido.id);
  }

  /** O cliente avalia o pedido uma vez, depois que ele chega (entregue ou retirado). */
  async avaliarComoCliente(
    cliente: Usuario,
    pedidoId: string,
    avaliacao: { nota: number; observacao: string | null },
    acesso: Acesso = ACESSO_COMPLETO,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.clienteId !== cliente.id)
      throw new NotFoundException('Pedido não encontrado.');
    if (this.antigoParaSessao(pedido, cliente, acesso)) {
      throw new ForbiddenException(
        'Para avaliar este pedido, entre com o código por SMS ou com a senha.',
      );
    }
    if (pedido.status !== 'entregue')
      throw new BadRequestException(
        'Dá para avaliar o pedido depois que ele chegar.',
      );
    const [atualizado] = await this.db
      .update(pedidos)
      .set({
        avaliacaoNota: avaliacao.nota,
        avaliacaoObservacao: avaliacao.observacao,
        avaliadoEm: new Date(),
      })
      .where(and(eq(pedidos.id, pedido.id), isNull(pedidos.avaliacaoNota)))
      .returning({ id: pedidos.id });
    if (!atualizado)
      throw new BadRequestException('Este pedido já foi avaliado.');
    return this.doCliente(cliente, pedido.id, acesso);
  }

  private async mudarStatus(
    pedido: Pedido,
    para: StatusPedido,
    ator: Ator,
    usuarioId?: string,
    campos: Partial<Pedido> = {},
    motivo?: string,
  ) {
    if (!podeTransicionar(pedido.modo, pedido.status, para, ator)) {
      const erro = new TransicaoInvalidaError(
        pedido.modo,
        pedido.status,
        para,
        ator,
      );
      throw new ConflictException(
        statusFinal(pedido.status)
          ? `Este pedido já foi ${rotulo(pedido.status)}.`
          : erro.message,
      );
    }

    // Atualiza só se o status ainda for o mesmo (evita duas pessoas mudando ao mesmo tempo).
    const [atualizado] = await this.db
      .update(pedidos)
      .set({ ...campos, status: para })
      .where(and(eq(pedidos.id, pedido.id), eq(pedidos.status, pedido.status)))
      .returning();
    if (!atualizado)
      throw new ConflictException(
        'O pedido mudou enquanto você mexia nele. Atualize a tela.',
      );

    await this.db.insert(historicoStatusPedido).values({
      pedidoId: pedido.id,
      de: pedido.status,
      para,
      ator,
      usuarioId: usuarioId ?? null,
      motivo: motivo ?? null,
    });
    if (para === 'pago') {
      await this.comandas.abrir(this.db, atualizado);
      await this.db.transaction((tx) => this.baixarEstoque(tx, pedido.id, true));
    }
    if (para === 'recusado' || para === 'cancelado') {
      await this.comandas.cancelarDoPedido(pedido.id);
      await this.db.transaction((tx) => this.devolverEstoque(tx, pedido.id));
      await this.fiscal.cancelarDoPedido(pedido.id, motivo ?? 'pedido cancelado');
    }
    if (para === 'pronto' && !pagaNoLocal(pedido.modo) && !pagaNaEntrega(pedido.formaPagamento))
      await this.fiscal.pedidoPagoFicouPronto(pedido.restauranteId, pedido.id);
    this.notificacoes.aoMudarStatus(atualizado, para, ator);

    if (
      exigeEstorno(pedido.modo, pedido.status, para) &&
      pedido.pagamentoGatewayId
    ) {
      const [pagamento] = await this.db
        .select()
        .from(pagamentos)
        .where(eq(pagamentos.gatewayId, pedido.pagamentoGatewayId))
        .limit(1);
      if (pagamento) await this.devolverPagamento(pagamento);
    }
    return atualizado;
  }

  // ---------- Entregas (painel do dono) ----------

  /**
   * Todas as entregas do restaurante num dia (AAAA-MM-DD, horário de Brasília), com o entregador de cada uma e
   * um resumo por entregador. No dia de hoje entram também as que ainda estão em andamento de dias anteriores.
   */
  async entregasDoRestaurante(
    restauranteId: string,
    dia: string,
    agora = new Date(),
  ) {
    const inicio = new Date(Date.parse(`${dia}T00:00:00Z`) + FUSO_BRASILIA_MS);
    const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
    const hoje = diaDeBrasilia(agora) === dia;
    const doDia = and(gte(pedidos.criadoEm, inicio), lt(pedidos.criadoEm, fim));
    const lista = await this.db
      .select()
      .from(pedidos)
      .where(
        and(
          eq(pedidos.restauranteId, restauranteId),
          eq(pedidos.modo, 'delivery'),
          notInArray(pedidos.status, ['aguardando_pagamento']),
          hoje ? or(doDia, notInArray(pedidos.status, FINAIS)) : doDia,
        ),
      )
      .orderBy(desc(pedidos.criadoEm))
      .limit(300);
    const entregas = await this.comItens(lista);
    const equipe = await this.entregadoresService.listar(restauranteId);

    const porEntregador = new Map<
      string,
      { emRota: number; entregues: number; taxasCentavos: number }
    >();
    for (const e of equipe)
      porEntregador.set(e.id, { emRota: 0, entregues: 0, taxasCentavos: 0 });
    const resumo = {
      aguardando: 0,
      emRota: 0,
      entregues: 0,
      canceladas: 0,
      taxasCentavos: 0,
    };
    const nomes = new Map(equipe.map((e) => [e.id, e.nome]));
    for (const p of entregas) {
      if (p.status === 'em_rota') resumo.emRota++;
      else if (p.status === 'entregue') {
        resumo.entregues++;
        resumo.taxasCentavos += p.taxaEntregaCentavos;
      } else if (p.status === 'cancelado' || p.status === 'recusado')
        resumo.canceladas++;
      else resumo.aguardando++;
      if (!p.entregadorId) continue;
      if (p.entregador && !nomes.has(p.entregadorId))
        nomes.set(p.entregadorId, p.entregador.nome);
      const linha = porEntregador.get(p.entregadorId) ?? {
        emRota: 0,
        entregues: 0,
        taxasCentavos: 0,
      };
      if (p.status === 'em_rota') linha.emRota++;
      if (p.status === 'entregue') {
        linha.entregues++;
        linha.taxasCentavos += p.taxaEntregaCentavos;
      }
      porEntregador.set(p.entregadorId, linha);
    }
    return {
      dia,
      resumo,
      entregadores: [...porEntregador.entries()].map(([id, linha]) => ({
        id,
        nome: nomes.get(id) ?? 'Entregador',
        ativo: equipe.some((e) => e.id === id),
        ...linha,
      })),
      entregas,
    };
  }

  /**
   * Quanto um entregador tem a receber num período (dias de Brasília, AAAA-MM-DD, de e até inclusive): cada entrega
   * que ele concluiu, com a taxa de entrega, e o total. Vale também para quem já saiu da equipe.
   */
  async extratoDoEntregador(
    restauranteId: string,
    entregadorId: string,
    de: string,
    ate: string,
  ) {
    if (!idValido(entregadorId))
      throw new NotFoundException('Entregador não encontrado.');
    const [entregador] = await this.db
      .select({
        id: entregadores.id,
        nome: entregadores.nome,
        ativo: entregadores.ativo,
      })
      .from(entregadores)
      .where(
        and(
          eq(entregadores.id, entregadorId),
          eq(entregadores.restauranteId, restauranteId),
        ),
      )
      .limit(1);
    if (!entregador) throw new NotFoundException('Entregador não encontrado.');
    const inicio = new Date(Date.parse(`${de}T00:00:00Z`) + FUSO_BRASILIA_MS);
    const fim = new Date(
      Date.parse(`${ate}T00:00:00Z`) + FUSO_BRASILIA_MS + 24 * 60 * 60 * 1000,
    );
    const lista = await this.db
      .select({
        id: pedidos.id,
        criadoEm: pedidos.criadoEm,
        nomeCliente: pedidos.nomeCliente,
        enderecoEntrega: pedidos.enderecoEntrega,
        taxaEntregaCentavos: pedidos.taxaEntregaCentavos,
        totalCentavos: pedidos.totalCentavos,
      })
      .from(pedidos)
      .where(
        and(
          eq(pedidos.restauranteId, restauranteId),
          eq(pedidos.entregadorId, entregadorId),
          eq(pedidos.status, 'entregue'),
          gte(pedidos.criadoEm, inicio),
          lt(pedidos.criadoEm, fim),
        ),
      )
      .orderBy(desc(pedidos.criadoEm));
    return {
      entregador,
      de,
      ate,
      quantidade: lista.length,
      totalCentavos: lista.reduce((s, p) => s + p.taxaEntregaCentavos, 0),
      entregas: lista.map((p) => ({
        ...p,
        numero: numeroDoPedido(p.id),
      })),
    };
  }

  /**
   * O que o próprio entregador tem a receber num período (dias de Brasília, de e até inclusive): cada entrega que
   * ele concluiu, com a taxa, o total e quanto cada restaurante deve a ele. Conta também restaurantes de que ele
   * já saiu, porque o valor das entregas feitas continua a receber.
   */
  async extratoDoProprioEntregador(usuario: Usuario, de: string, ate: string) {
    const cadastros = await this.db
      .select({ id: entregadores.id })
      .from(entregadores)
      .where(eq(entregadores.telefone, usuario.telefone));
    if (cadastros.length === 0)
      throw new ForbiddenException(
        'Seu celular não está cadastrado como entregador de nenhum restaurante.',
      );
    const inicio = new Date(Date.parse(`${de}T00:00:00Z`) + FUSO_BRASILIA_MS);
    const fim = new Date(
      Date.parse(`${ate}T00:00:00Z`) + FUSO_BRASILIA_MS + 24 * 60 * 60 * 1000,
    );
    const lista = await this.db
      .select({
        id: pedidos.id,
        criadoEm: pedidos.criadoEm,
        nomeCliente: pedidos.nomeCliente,
        enderecoEntrega: pedidos.enderecoEntrega,
        taxaEntregaCentavos: pedidos.taxaEntregaCentavos,
        totalCentavos: pedidos.totalCentavos,
        restauranteId: pedidos.restauranteId,
        restaurante: restaurantes.nome,
      })
      .from(pedidos)
      .innerJoin(restaurantes, eq(restaurantes.id, pedidos.restauranteId))
      .where(
        and(
          inArray(
            pedidos.entregadorId,
            cadastros.map((c) => c.id),
          ),
          eq(pedidos.status, 'entregue'),
          gte(pedidos.criadoEm, inicio),
          lt(pedidos.criadoEm, fim),
        ),
      )
      .orderBy(desc(pedidos.criadoEm));
    const porRestaurante = new Map<
      string,
      { id: string; nome: string; quantidade: number; totalCentavos: number }
    >();
    for (const p of lista) {
      const r = porRestaurante.get(p.restauranteId) ?? {
        id: p.restauranteId,
        nome: p.restaurante,
        quantidade: 0,
        totalCentavos: 0,
      };
      r.quantidade++;
      r.totalCentavos += p.taxaEntregaCentavos;
      porRestaurante.set(p.restauranteId, r);
    }
    return {
      de,
      ate,
      quantidade: lista.length,
      totalCentavos: lista.reduce((s, p) => s + p.taxaEntregaCentavos, 0),
      restaurantes: [...porRestaurante.values()].sort(
        (a, b) => b.totalCentavos - a.totalCentavos,
      ),
      entregas: lista.map((p) => ({
        ...p,
        numero: numeroDoPedido(p.id),
      })),
    };
  }

  // ---------- Entregador ----------

  /** Cadastros de entregador ligados ao celular de quem entrou (pode trabalhar para mais de um restaurante). */
  private async cadastrosDoEntregador(usuario: Usuario) {
    return this.db
      .select({ id: entregadores.id })
      .from(entregadores)
      .where(
        and(
          eq(entregadores.telefone, usuario.telefone),
          eq(entregadores.ativo, true),
        ),
      )
      .then((l) => l.map((e) => e.id));
  }

  /**
   * Entregas deste entregador: as que vai buscar (recebidas, na cozinha ou prontas) e as em rota, de qualquer dia,
   * e as entregues nas últimas 12 horas.
   */
  async entregasDoEntregador(usuario: Usuario) {
    const ids = await this.cadastrosDoEntregador(usuario);
    if (ids.length === 0)
      throw new ForbiddenException(
        'Seu celular não está cadastrado como entregador de nenhum restaurante.',
      );
    const desde = new Date(Date.now() - 12 * 60 * 60 * 1000);
    const lista = await this.db
      .select({
        pedido: pedidos,
        restaurante: restaurantes.nome,
        enderecoRestaurante: restaurantes.enderecoTexto,
      })
      .from(pedidos)
      .innerJoin(restaurantes, eq(restaurantes.id, pedidos.restauranteId))
      .where(
        and(
          inArray(pedidos.entregadorId, ids),
          or(
            // O dono pode escolher o entregador assim que o pedido chega; ele já vê o que vai levar.
            inArray(pedidos.status, [...ESCOLHE_ENTREGADOR, 'em_rota']),
            and(eq(pedidos.status, 'entregue'), gte(pedidos.criadoEm, desde)),
          ),
        ),
      )
      .orderBy(desc(pedidos.criadoEm))
      .limit(50);
    const comItens = await this.comItens(lista.map((l) => l.pedido));
    return comItens.map((p, i) => ({
      ...p,
      restaurante: lista[i]!.restaurante,
      enderecoRestaurante: lista[i]!.enderecoRestaurante,
    }));
  }

  /** O celular do entregador manda a posição enquanto tem entrega; o cliente vê no mapa. */
  async atualizarLocalizacao(
    usuario: Usuario,
    latitude: number,
    longitude: number,
  ) {
    const ids = await this.cadastrosDoEntregador(usuario);
    if (ids.length === 0)
      throw new ForbiddenException(
        'Seu celular não está cadastrado como entregador de nenhum restaurante.',
      );
    await this.db
      .update(entregadores)
      .set({ latitude, longitude, localizacaoEm: new Date() })
      .where(inArray(entregadores.id, ids));
  }

  /**
   * O entregador confirma a entrega com o código que o cliente vê no app.
   * Se o cliente pagou na entrega de outro jeito do que escolheu no pedido, o entregador informa a forma usada,
   * e é ela que vale no caixa e nos relatórios. Pedido já pago pelo app não muda.
   */
  async entregarComoEntregador(
    usuario: Usuario,
    pedidoId: string,
    codigo: string | undefined,
    formaPagamento?: FormaPagamento,
  ) {
    const ids = await this.cadastrosDoEntregador(usuario);
    const pedido = await this.buscar(pedidoId);
    if (!pedido.entregadorId || !ids.includes(pedido.entregadorId))
      throw new NotFoundException('Pedido não encontrado.');
    if (pedido.status === 'em_rota') conferirCodigo(pedido, codigo);
    const campos: Partial<Pedido> = {};
    if (formaPagamento && formaPagamento !== pedido.formaPagamento) {
      if (!pagaNaEntrega(pedido.formaPagamento))
        throw new BadRequestException(
          'Este pedido já foi pago pelo app. Não cobre nada do cliente.',
        );
      campos.formaPagamento = formaPagamento;
      // O troco era para o dinheiro que o cliente ia dar; em outra forma não vale mais.
      if (formaPagamento !== 'dinheiro') campos.trocoParaCentavos = null;
    }
    await this.mudarStatus(
      pedido,
      'entregue',
      'entregador',
      usuario.id,
      campos,
    );
    return this.detalhe(pedido.id);
  }

  // ---------- Leitura ----------

  async doCliente(
    cliente: Usuario,
    pedidoId: string,
    acesso: Acesso = ACESSO_COMPLETO,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.clienteId !== cliente.id)
      throw new NotFoundException('Pedido não encontrado.');
    // Nome e WhatsApp da loja: o cliente fala com o restaurante pela tela do pedido.
    // Sem WhatsApp cadastrado, vale o celular da loja (do cadastro).
    const [loja] = await this.db
      .select({
        nome: restaurantes.nome,
        whatsapp: restaurantes.whatsapp,
        telefone: restaurantes.telefone,
      })
      .from(restaurantes)
      .where(eq(restaurantes.id, pedido.restauranteId));
    const detalhe = await this.detalhe(pedido.id, { comCodigoEntrega: true });
    return this.mascararSeAntigo(
      {
        ...detalhe,
        restaurante: loja?.nome,
        whatsappRestaurante: loja ? (loja.whatsapp ?? loja.telefone) : null,
        // A nota traz o CPF e o endereço completos: não aparece para quem entrou só com o celular.
        nota: dadosEscondidos(acesso, cliente) ? null : await this.fiscal.linkDoCliente(pedido.id),
      },
      pedido,
      cliente,
      acesso,
    );
  }

  async listarDoCliente(cliente: Usuario, acesso: Acesso = ACESSO_COMPLETO) {
    const lista = await this.db
      .select({ pedido: pedidos, restaurante: restaurantes.nome })
      .from(pedidos)
      .innerJoin(restaurantes, eq(restaurantes.id, pedidos.restauranteId))
      .where(eq(pedidos.clienteId, cliente.id))
      .orderBy(desc(pedidos.criadoEm))
      .limit(50);
    // Com os itens, para o cliente rever o que pediu (histórico no carrinho).
    // O código de entrega vai junto: o cliente o vê no link da loja (pedidos antigos de sessão só com o celular, não).
    const completos = await this.comItens(
      lista.map(({ pedido }) => pedido),
      { comCodigoEntrega: true },
    );
    return completos.map((p, i) => ({
      ...this.mascararSeAntigo(p, lista[i]!.pedido, cliente, acesso),
      restaurante: lista[i]!.restaurante,
    }));
  }

  /**
   * Sessão só com o celular: pedidos feitos antes dela aparecem sem o endereço, o celular e o código de entrega.
   * Dá para ver o que foi pedido, mas não para descobrir onde a pessoa mora.
   */
  private mascararSeAntigo<T extends object>(
    dadosPublicos: T,
    pedido: Pedido,
    cliente: Usuario,
    acesso: Acesso,
  ): T {
    if (!this.antigoParaSessao(pedido, cliente, acesso)) return dadosPublicos;
    return {
      ...dadosPublicos,
      enderecoEntrega: pedido.enderecoEntrega
        ? mascararEndereco(pedido.enderecoEntrega)
        : null,
      complementoEntrega: null,
      latitudeEntrega: null,
      longitudeEntrega: null,
      telefoneCliente: null,
      nomeCliente: pedido.nomeCliente ? primeiroNome(pedido.nomeCliente) : null,
      codigoEntrega: undefined,
      mascarado: true,
    };
  }

  private antigoParaSessao(pedido: Pedido, cliente: Usuario, acesso: Acesso) {
    return dadosEscondidos(acesso, cliente) && pedido.criadoEm < acesso.desde;
  }

  /**
   * Painel do restaurante. Pedidos de delivery só aparecem depois de pagos.
   * `ativos` mostra só o que ainda não terminou.
   */
  async listarDoRestaurante(restauranteId: string, ativos: boolean) {
    return this.listarParaOPainel(restauranteId, ativos ? notInArray(pedidos.status, FINAIS) : undefined, {
      antigosPrimeiro: ativos,
      limite: 100,
    });
  }

  /**
   * Acompanhar pedidos: todos os pedidos feitos num dia (AAAA-MM-DD, horário de Brasília). No dia de hoje entram
   * também os de dias anteriores que ainda não terminaram, para quem trabalha depois da meia-noite não perder nenhum.
   */
  async listarDoDia(restauranteId: string, dia: string, agora = new Date()) {
    const inicio = new Date(Date.parse(`${dia}T00:00:00Z`) + FUSO_BRASILIA_MS);
    const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
    const doDia = and(gte(pedidos.criadoEm, inicio), lt(pedidos.criadoEm, fim));
    const hoje = diaDeBrasilia(agora) === dia;
    return this.listarParaOPainel(restauranteId, hoje ? or(doDia, notInArray(pedidos.status, FINAIS)) : doDia);
  }

  private async listarParaOPainel(
    restauranteId: string,
    filtro: SQL | undefined,
    { antigosPrimeiro = false, limite }: { antigosPrimeiro?: boolean; limite?: number } = {},
  ) {
    const consulta = this.db
      .select()
      .from(pedidos)
      .where(
        and(eq(pedidos.restauranteId, restauranteId), notInArray(pedidos.status, ['aguardando_pagamento']), filtro),
      )
      .orderBy(antigosPrimeiro ? asc(pedidos.criadoEm) : desc(pedidos.criadoEm));
    const lista = await (limite ? consulta.limit(limite) : consulta);
    const [comItens, doPedido, cozinha, motivos] = await Promise.all([
      this.comItens(lista),
      this.comandas.dosPedidos(lista.map((p) => p.id)),
      this.dadosDaCozinha(lista),
      this.motivosDosCancelados(lista),
    ]);
    return comItens.map((p) => ({
      ...p,
      comanda: doPedido.get(p.id) ?? null,
      mesaNumero: cozinha.mesas.get(p.id) ?? null,
      statusDesde: cozinha.desde.get(p.id) ?? p.criadoEm,
      motivoCancelamento: motivos.get(p.id) ?? null,
    }));
  }

  /** Por que cada pedido recusado ou cancelado pelo restaurante saiu. Só vai para o painel, nunca para o cliente. */
  private async motivosDosCancelados(lista: Pedido[]) {
    const ids = lista.filter((p) => p.status === 'recusado' || p.status === 'cancelado').map((p) => p.id);
    if (ids.length === 0) return new Map<string, string>();
    const linhas = await this.db
      .select({ pedidoId: historicoStatusPedido.pedidoId, motivo: historicoStatusPedido.motivo })
      .from(historicoStatusPedido)
      .where(and(inArray(historicoStatusPedido.pedidoId, ids), isNotNull(historicoStatusPedido.motivo)));
    return new Map(linhas.map((l) => [l.pedidoId, l.motivo!]));
  }

  /**
   * Para o painel da cozinha: o número da mesa de cada pedido de mesa e desde quando o pedido está no status atual
   * (a última mudança no histórico), para mostrar há quanto tempo está na fila ou no fogo.
   */
  private async dadosDaCozinha(lista: Pedido[]) {
    const mesasPorPedido = new Map<string, string>();
    const desde = new Map<string, Date>();
    if (lista.length === 0) return { mesas: mesasPorPedido, desde };
    const ids = lista.map((p) => p.id);
    const idsContas = [
      ...new Set(
        lista.map((p) => p.contaMesaId).filter((id): id is string => !!id),
      ),
    ];
    const [doHistorico, dasContas] = await Promise.all([
      this.db
        .select({
          pedidoId: historicoStatusPedido.pedidoId,
          em: max(historicoStatusPedido.criadoEm),
        })
        .from(historicoStatusPedido)
        .where(inArray(historicoStatusPedido.pedidoId, ids))
        .groupBy(historicoStatusPedido.pedidoId),
      idsContas.length > 0
        ? this.db
            .select({ contaId: contasMesa.id, numero: mesas.numero })
            .from(contasMesa)
            .innerJoin(mesas, eq(mesas.id, contasMesa.mesaId))
            .where(inArray(contasMesa.id, idsContas))
        : Promise.resolve([]),
    ]);
    for (const h of doHistorico)
      if (h.em) desde.set(h.pedidoId, new Date(h.em));
    const numeroDaConta = new Map(dasContas.map((c) => [c.contaId, c.numero]));
    for (const p of lista) {
      const numero = p.contaMesaId
        ? numeroDaConta.get(p.contaMesaId)
        : undefined;
      if (numero) mesasPorPedido.set(p.id, numero);
    }
    return { mesas: mesasPorPedido, desde };
  }

  async detalhe(pedidoId: string, opcoes: { comCodigoEntrega?: boolean } = {}) {
    const pedido = await this.buscar(pedidoId);
    const [comItens] = await this.comItens([pedido], opcoes);
    const historico = await this.db
      .select({
        de: historicoStatusPedido.de,
        para: historicoStatusPedido.para,
        em: historicoStatusPedido.criadoEm,
      })
      .from(historicoStatusPedido)
      .where(eq(historicoStatusPedido.pedidoId, pedido.id))
      .orderBy(asc(historicoStatusPedido.criadoEm));
    return { ...comItens, historico };
  }

  private async comItens(
    lista: Pedido[],
    opcoes: { comCodigoEntrega?: boolean } = {},
  ) {
    if (lista.length === 0) return [];
    const itens = await this.db
      .select()
      .from(itensPedido)
      .where(
        inArray(
          itensPedido.pedidoId,
          lista.map((p) => p.id),
        ),
      );
    const idsEntregadores = [
      ...new Set(
        lista.map((p) => p.entregadorId).filter((id): id is string => !!id),
      ),
    ];
    const doPedido =
      idsEntregadores.length > 0
        ? await this.db
            .select({
              id: entregadores.id,
              nome: entregadores.nome,
              telefone: entregadores.telefone,
              marcaMoto: entregadores.marcaMoto,
              fotoUrl: entregadores.fotoUrl,
              modeloMoto: entregadores.modeloMoto,
              latitude: entregadores.latitude,
              longitude: entregadores.longitude,
              localizacaoEm: entregadores.localizacaoEm,
            })
            .from(entregadores)
            .where(inArray(entregadores.id, idsEntregadores))
        : [];
    const idsGarcons = [
      ...new Set(
        lista.map((p) => p.garcomId).filter((id): id is string => !!id),
      ),
    ];
    const garcons =
      idsGarcons.length > 0
        ? await this.db
            .select({ id: funcionarios.id, nome: funcionarios.nome })
            .from(funcionarios)
            .where(inArray(funcionarios.id, idsGarcons))
        : [];
    return lista.map((p) => ({
      ...this.publicar(p, opcoes),
      garcom: garcons.find((g) => g.id === p.garcomId) ?? null,
      entregador: publicarEntregador(
        doPedido.find((e) => e.id === p.entregadorId),
        p.status,
      ),
      itens: itens
        .filter((i) => i.pedidoId === p.id)
        .map((i) => ({
          nome: i.nome,
          quantidade: i.quantidade,
          precoUnitarioCentavos: i.precoUnitarioCentavos,
          adicionais: i.adicionaisTexto,
          observacao: i.observacao,
          brinde: i.brinde,
        })),
    }));
  }

  /** O código de entrega só vai para o cliente; o restaurante e o entregador não o veem. */
  private publicar(p: Pedido, { comCodigoEntrega = false } = {}) {
    // A comissão do garçom é assunto do restaurante: não vai para o cliente.
    const {
      codigoEntrega,
      pagamentoGatewayId: _gateway,
      comissaoPontosBase: _comissao,
      cpfNota: _cpf,
      ...resto
    } = p;
    return {
      ...resto,
      numero: numeroDoPedido(p.id),
      ...(comCodigoEntrega ? { codigoEntrega } : {}),
    };
  }

  private resumoPagamento(p: typeof pagamentos.$inferSelect) {
    return {
      id: p.id,
      forma: p.forma,
      status: p.status,
      valorCentavos: p.valorCentavos,
      pixCopiaECola: p.pixCopiaECola,
      urlPagamento: p.urlPagamento,
      simulado: p.gateway === 'simulado',
    };
  }

  async pagamentoDoPedido(
    cliente: Usuario,
    pedidoId: string,
    acesso: Acesso = ACESSO_COMPLETO,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.clienteId !== cliente.id)
      throw new NotFoundException('Pedido não encontrado.');
    if (this.antigoParaSessao(pedido, cliente, acesso))
      throw new NotFoundException('Pedido não encontrado.');
    await this.conferirDoCliente(pedido.id);
    const [p] = await this.db
      .select()
      .from(pagamentos)
      .where(eq(pagamentos.pedidoId, pedido.id))
      .orderBy(desc(pagamentos.criadoEm))
      .limit(1);
    if (!p)
      throw new NotFoundException('Este pedido não tem pagamento pelo app.');
    return this.resumoPagamento(p);
  }

  private async buscar(id: string): Promise<Pedido> {
    if (!idValido(id)) throw new NotFoundException('Pedido não encontrado.');
    const [p] = await this.db
      .select()
      .from(pedidos)
      .where(eq(pedidos.id, id))
      .limit(1);
    if (!p) throw new NotFoundException('Pedido não encontrado.');
    return p;
  }

  private async itensDoCardapio(restauranteId: string) {
    const { categorias, semCategoria } =
      await this.cardapio.montar(restauranteId);
    // Item de categoria desativada conta como pausado.
    const dasCategorias = categorias.flatMap((c) =>
      c.ativa ? c.itens : c.itens.map((i) => ({ ...i, disponivel: false })),
    );
    return [...dasCategorias, ...semCategoria];
  }

  // ---------- Mesas ----------

  async mesaPorCodigo(codigoQr: string) {
    const [linha] = await this.db
      .select({ mesa: mesas })
      .from(mesas)
      .where(and(eq(mesas.codigoQr, codigoQr), eq(mesas.ativa, true)))
      .limit(1);
    if (!linha)
      throw new NotFoundException('Mesa não encontrada. Peça ajuda ao garçom.');
    const loja = await this.cardapio.lojaVisivel(linha.mesa.restauranteId);
    return { mesa: linha.mesa, loja };
  }

  /** Dados que a página do QR Code mostra: restaurante, número da mesa e pedidos da conta aberta. */
  async paginaDaMesa(codigoQr: string) {
    const { mesa, loja } = await this.mesaPorCodigo(codigoQr);
    return {
      restaurante: this.cardapio.resumoLoja(loja),
      mesa: { numero: mesa.numero },
      conta: await this.contaAberta(mesa.id),
    };
  }

  async contaAberta(mesaId: string) {
    const [conta] = await this.db
      .select()
      .from(contasMesa)
      .where(and(eq(contasMesa.mesaId, mesaId), isNull(contasMesa.pagaEm)))
      .limit(1);
    if (!conta) return null;
    const lista = await this.db
      .select()
      .from(pedidos)
      .where(eq(pedidos.contaMesaId, conta.id))
      .orderBy(asc(pedidos.criadoEm));
    const comItens = await this.comItens(lista);
    const validos = comItens.filter(
      (p) => p.status !== 'cancelado' && p.status !== 'recusado',
    );
    // Tudo o que a mesa consumiu, somado por item (mesmo produto com os mesmos adicionais e preço numa linha só).
    const itens = new Map<
      string,
      {
        nome: string;
        adicionais: string | null;
        quantidade: number;
        precoUnitarioCentavos: number;
        totalCentavos: number;
      }
    >();
    for (const i of validos.flatMap((p) => p.itens)) {
      const chave = `${i.nome}|${i.adicionais ?? ''}|${i.precoUnitarioCentavos}`;
      const linha = itens.get(chave) ?? {
        nome: i.nome,
        adicionais: i.adicionais,
        quantidade: 0,
        precoUnitarioCentavos: i.precoUnitarioCentavos,
        totalCentavos: 0,
      };
      linha.quantidade += i.quantidade;
      linha.totalCentavos += i.precoUnitarioCentavos * i.quantidade;
      itens.set(chave, linha);
    }
    return {
      id: conta.id,
      abertaEm: conta.abertaEm,
      fechamentoPedidoEm: conta.fechamentoPedidoEm,
      formaPreferida: conta.formaPreferida,
      pedidos: comItens,
      itens: [...itens.values()],
      totalCentavos: validos.reduce((t, p) => t + p.totalCentavos, 0),
    };
  }

  /**
   * O cliente, pela página do QR Code, pede para fechar a comanda (e diz como prefere pagar).
   * O restaurante é avisado; o pagamento continua no caixa ou na maquininha do garçom.
   */
  async pedirFechamento(codigoQr: string, forma: FormaRecebimento | null) {
    if (forma === 'app')
      throw new BadRequestException(
        'Na mesa, o pagamento é no caixa ou na maquininha.',
      );
    const { mesa, loja } = await this.mesaPorCodigo(codigoQr);
    const conta = await this.contaAberta(mesa.id);
    if (!conta || conta.pedidos.length === 0)
      throw new BadRequestException('Esta mesa ainda não tem pedidos.');
    if (conta.totalCentavos === 0)
      throw new BadRequestException('Não há nada a pagar nesta mesa.');
    await this.db
      .update(contasMesa)
      .set({ fechamentoPedidoEm: new Date(), formaPreferida: forma })
      .where(eq(contasMesa.id, conta.id));
    this.notificacoes.aoPedirFechamento({
      restauranteId: mesa.restauranteId,
      pedidoId: conta.pedidos.at(-1)!.id,
      mesa: mesa.numero,
      totalCentavos: conta.totalCentavos,
      forma,
      // O garçom responsável: o da mesa e quem atendeu os pedidos desta comanda. Sem mesas distribuídas, todos.
      todosGarcons: !loja.distribuirMesas,
      garcomIds: [
        ...new Set(
          [loja.distribuirMesas ? mesa.garcomId : null, ...conta.pedidos.map((p) => p.garcomId)].filter(
            (id): id is string => !!id,
          ),
        ),
      ],
    });
    return this.paginaDaMesa(codigoQr);
  }

  async listarMesas(restauranteId: string) {
    const lista = await this.db
      .select()
      .from(mesas)
      .where(and(eq(mesas.restauranteId, restauranteId), eq(mesas.ativa, true)))
      .orderBy(asc(mesas.numero));
    return Promise.all(
      lista.map(async (m) => {
        const conta = await this.contaAberta(m.id);
        return {
          ...(await this.linkDaMesa(m.id, m.numero, m.codigoQr)),
          garcomId: m.garcomId,
          situacao: situacaoDaMesa(conta),
          conta,
        };
      }),
    );
  }

  async criarMesa(restauranteId: string, numero: string) {
    const [existente] = await this.db
      .select()
      .from(mesas)
      .where(
        and(eq(mesas.restauranteId, restauranteId), eq(mesas.numero, numero)),
      )
      .limit(1);
    if (existente?.ativa)
      throw new ConflictException(`A mesa ${numero} já existe.`);
    const codigoQr = randomBytes(9).toString('base64url');
    const [mesa] = existente
      ? await this.db
          .update(mesas)
          .set({ ativa: true, codigoQr })
          .where(eq(mesas.id, existente.id))
          .returning()
      : await this.db
          .insert(mesas)
          .values({ restauranteId, numero, codigoQr })
          .returning();
    return this.linkDaMesa(mesa.id, mesa.numero, mesa.codigoQr);
  }

  /** Link da mesa e o QR Code dele em PNG (data URL), pronto para mostrar ou imprimir. */
  private async linkDaMesa(id: string, numero: string, codigoQr: string) {
    const link = `${this.config.appUrl}/mesa/${codigoQr}`;
    const qrCodePng = await QRCode.toDataURL(link, { width: 512, margin: 2 });
    return { id, numero, link, qrCodePng };
  }

  /** Garçom da mesa (null tira), escolhido pelo dono quando as mesas são distribuídas. Vale para os próximos pedidos dela. */
  async definirGarcomDaMesa(
    restauranteId: string,
    mesaId: string,
    garcomId: string | null,
  ) {
    const mesa = await this.mesaDoRestaurante(restauranteId, mesaId);
    if (garcomId) {
      const [loja] = await this.db
        .select({ distribuirMesas: restaurantes.distribuirMesas })
        .from(restaurantes)
        .where(eq(restaurantes.id, restauranteId));
      if (!loja?.distribuirMesas)
        throw new ConflictException(
          'Ligue "Distribuir mesas entre os garçons" em Minha loja para escolher o garçom de cada mesa.',
        );
    }
    if (garcomId)
      await this.funcionariosService.garcom(restauranteId, garcomId);
    await this.db.update(mesas).set({ garcomId }).where(eq(mesas.id, mesa.id));
    return { id: mesa.id, numero: mesa.numero, garcomId };
  }

  /** Troca o garçom de um pedido de mesa (ex.: outro garçom atendeu). A comissão passa a ser a dele. */
  async definirGarcomDoPedido(
    restauranteId: string,
    pedidoId: string,
    garcomId: string | null,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.restauranteId !== restauranteId)
      throw new NotFoundException('Pedido não encontrado.');
    if (pedido.modo !== 'mesa')
      throw new BadRequestException('Só pedidos de mesa têm garçom.');
    const garcom = garcomId
      ? await this.funcionariosService.garcomDisponivel(restauranteId, garcomId)
      : null;
    const [loja] = await this.db
      .select({ comissaoGarcons: restaurantes.comissaoGarcons })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId));
    await this.db
      .update(pedidos)
      .set({
        garcomId: garcom?.id ?? null,
        comissaoPontosBase: loja?.comissaoGarcons
          ? (garcom?.comissaoPontosBase ?? null)
          : null,
      })
      .where(eq(pedidos.id, pedido.id));
    this.notificacoes.aoMudarPedido(pedido);
    const [atualizado] = await this.comItens([await this.buscar(pedido.id)]);
    return atualizado;
  }

  /**
   * Escolhe (ou tira, com null) o entregador de um delivery antes de sair para entrega.
   * Ele é avisado quando o pedido ficar pronto; se já estiver pronto, na hora.
   */
  async definirEntregadorDoPedido(
    restauranteId: string,
    pedidoId: string,
    entregadorId: string | null,
  ) {
    const pedido = await this.buscar(pedidoId);
    if (pedido.restauranteId !== restauranteId)
      throw new NotFoundException('Pedido não encontrado.');
    if (pedido.modo !== 'delivery')
      throw new BadRequestException('Só pedidos de delivery têm entregador.');
    if (!ESCOLHE_ENTREGADOR.includes(pedido.status))
      throw new ConflictException(
        statusFinal(pedido.status) || pedido.status === 'em_rota'
          ? 'Este pedido já saiu para entrega ou foi encerrado.'
          : 'Escolha o entregador depois que o pedido for aceito.',
      );
    const entregador = entregadorId
      ? await this.entregadoresService.disponivel(
          restauranteId,
          entregadorId,
        )
      : null;
    const [atualizado] = await this.db
      .update(pedidos)
      .set({ entregadorId: entregador?.id ?? null })
      .where(and(eq(pedidos.id, pedido.id), eq(pedidos.status, pedido.status)))
      .returning();
    if (!atualizado)
      throw new ConflictException(
        'O pedido mudou enquanto você mexia nele. Atualize a tela.',
      );
    if (atualizado.entregadorId !== pedido.entregadorId)
      this.notificacoes.aoEscolherEntregador(atualizado);
    const [comItens] = await this.comItens([atualizado]);
    return comItens;
  }

  /** O entregador escolhido pegou o pedido pronto no restaurante e saiu para entregar. */
  async sairComoEntregador(usuario: Usuario, pedidoId: string) {
    const ids = await this.cadastrosDoEntregador(usuario);
    const pedido = await this.buscar(pedidoId);
    if (!pedido.entregadorId || !ids.includes(pedido.entregadorId))
      throw new NotFoundException('Pedido não encontrado.');
    if (pedido.status !== 'pronto')
      throw new ConflictException(
        pedido.status === 'em_rota'
          ? 'Este pedido já saiu para entrega.'
          : 'O pedido ainda não está pronto.',
      );
    await this.mudarStatus(pedido, 'em_rota', 'entregador', usuario.id);
    return this.detalhe(pedido.id);
  }

  /** Garçom da mesa, se ainda estiver na equipe como garçom e fora dos horários bloqueados. Sem ele, todos são avisados. */
  private async garcomDaMesa(restauranteId: string, garcomId: string | null) {
    if (!garcomId) return null;
    return this.funcionariosService
      .garcomDisponivel(restauranteId, garcomId)
      .catch(() => null);
  }

  async desativarMesa(restauranteId: string, mesaId: string) {
    const mesa = await this.mesaDoRestaurante(restauranteId, mesaId);
    if (await this.contaAberta(mesa.id))
      throw new ConflictException('Feche a conta da mesa antes de removê-la.');
    await this.db
      .update(mesas)
      .set({ ativa: false })
      .where(eq(mesas.id, mesa.id));
  }

  /**
   * O garçom recebeu no caixa ou na maquininha: fecha a conta da mesa e as comandas abertas dela
   * (com a forma de pagamento, se informada).
   */
  async fecharConta(
    restauranteId: string,
    mesaId: string,
    usuarioId: string,
    forma: FormaRecebimento | null = null,
    cpf?: string,
  ) {
    const mesa = await this.mesaDoRestaurante(restauranteId, mesaId);
    const conta = await this.contaAberta(mesa.id);
    if (!conta)
      throw new BadRequestException('Esta mesa não tem conta aberta.');
    const pendentes = conta.pedidos.filter((p) => !FINAIS.includes(p.status));
    if (pendentes.length) {
      throw new ConflictException(
        'Ainda há pedidos desta mesa em andamento. Marque-os como servidos ou cancele.',
      );
    }
    await this.comandas.fecharDaConta(
      restauranteId,
      conta.id,
      usuarioId,
      forma,
      cpf,
    );
    await this.db
      .update(contasMesa)
      .set({ pagaEm: new Date() })
      .where(eq(contasMesa.id, conta.id));
    return { ...conta, pagaEm: new Date() };
  }

  private async mesaDoRestaurante(restauranteId: string, mesaId: string) {
    if (!idValido(mesaId)) throw new NotFoundException('Mesa não encontrada.');
    const [m] = await this.db
      .select()
      .from(mesas)
      .where(
        and(
          eq(mesas.id, mesaId),
          eq(mesas.restauranteId, restauranteId),
          eq(mesas.ativa, true),
        ),
      )
      .limit(1);
    if (!m) throw new NotFoundException('Mesa não encontrada.');
    return m;
  }

  // ---------- Mercado Pago ----------

  /**
   * Aviso do Mercado Pago. Ele nunca é tratado como prova: só diz qual pagamento reler, com o token da loja. Por isso
   * não há segredo de webhook, e um aviso falso não muda nada.
   */
  async webhookMercadoPago(corpo: unknown): Promise<{ recebido: true }> {
    const c = corpo as { type?: unknown; user_id?: unknown; data?: { id?: unknown } } | null;
    const id = lerNumero(c?.data?.id);
    const mpUserId = lerNumero(c?.user_id);
    if (c?.type !== 'payment' || !id || !mpUserId) return { recebido: true };
    const lojas = await this.contas.lojasDaConta(mpUserId);
    if (!lojas.length) return { recebido: true };
    try {
      const pagamento = await this.contas.usar(lojas[0], (token) => this.mp.pagamento(token, id));
      const pedidoId = pagamento.external_reference;
      if (!idValido(pedidoId)) return { recebido: true };
      const [achado] = await this.db
        .select({ cobranca: pagamentos })
        .from(pagamentos)
        .innerJoin(pedidos, eq(pagamentos.pedidoId, pedidos.id))
        .where(
          and(
            eq(pagamentos.pedidoId, pedidoId!),
            eq(pagamentos.gateway, 'mercado_pago'),
            inArray(pedidos.restauranteId, lojas),
          ),
        )
        .limit(1);
      if (achado) await this.aplicarMercadoPago(achado.cobranca.id, pagamento, mpUserId);
    } catch (e) {
      // Pagamento que não existe ou loja sem acesso: repetir o aviso não adianta. Fora do ar, o Mercado Pago repete.
      const semVolta = (e instanceof ErroMercadoPago && e.status < 500) || e instanceof ErroGateway;
      if (!semVolta) throw e;
      this.logger.warn(`Aviso do Mercado Pago ignorado (${id}): ${(e as Error).message}`);
    }
    return { recebido: true };
  }

  /** Leva para o pedido a situação de um pagamento, lida do Mercado Pago. */
  private async aplicarMercadoPago(cobrancaId: string, p: PagamentoMercadoPago, mpUserId: string) {
    // Só vale dinheiro que entrou na conta desta loja.
    if (p.collector_id !== undefined && String(p.collector_id) !== mpUserId) return;
    const cobranca = await this.pagamentoPorId(cobrancaId);
    const id = String(p.id);
    const esperando = ESPERANDO_PAGAMENTO.includes(cobranca.status);

    if (!esperando) {
      if (cobranca.gatewayPagamentoId !== id) {
        // A mesma página foi paga duas vezes: o segundo pagamento volta inteiro.
        if (p.status === 'approved' && !foiDevolvido(p)) await this.devolverAvulso(cobranca, id);
      } else if (foiDevolvido(p)) {
        // A loja devolveu direto no Mercado Pago, ou o cliente contestou no cartão.
        await this.db
          .update(pagamentos)
          .set({ status: 'estornada', estornoErro: null })
          .where(eq(pagamentos.id, cobranca.id));
      }
      return;
    }
    if (p.status !== 'approved') {
      const situacao = SITUACAO_MERCADO_PAGO[p.status];
      if (!situacao || situacao === cobranca.status) return;
      const [mudou] = await this.db
        .update(pagamentos)
        .set({ status: situacao })
        .where(and(eq(pagamentos.id, cobranca.id), inArray(pagamentos.status, ESPERANDO_PAGAMENTO)))
        .returning({ pedidoId: pagamentos.pedidoId });
      if (mudou) this.notificacoes.aoMudarPedido(await this.buscar(mudou.pedidoId));
      return;
    }
    if (foiDevolvido(p)) return;
    if (p.currency_id !== 'BRL' || Math.round(p.transaction_amount * 100) !== cobranca.valorCentavos) {
      this.logger.warn(`Pagamento ${id} com valor diferente do pedido ${cobranca.pedidoId}: devolvendo.`);
      await this.devolverAvulso(cobranca, id);
      return;
    }
    await this.confirmarPagamento('mercado_pago', cobranca.gatewayId, {
      gatewayPagamentoId: id,
      forma: formaDoMercadoPago(p.payment_type_id),
    });
  }

  /** Devolve um pagamento que não vale para o pedido (em dobro ou com o valor errado). */
  private async devolverAvulso(cobranca: Cobranca, gatewayPagamentoId: string) {
    const { restauranteId } = await this.buscar(cobranca.pedidoId);
    await this.gateway
      .estornar({
        id: cobranca.id,
        restauranteId,
        gatewayId: cobranca.gatewayId,
        gatewayPagamentoId,
        valorCentavos: cobranca.valorCentavos,
        tentativas: 0,
      })
      .catch((e: Error) => {
        // Não é ErroGateway de propósito: o webhook responde erro e o Mercado Pago avisa de novo mais tarde.
        throw new Error(`Falta devolver o pagamento ${gatewayPagamentoId}: ${e.message}`);
      });
  }

  /** Procura no Mercado Pago o pagamento de uma cobrança ainda não paga. */
  private async conferirCobranca(cobranca: Cobranca) {
    await this.db.update(pagamentos).set({ conferidoEm: new Date() }).where(eq(pagamentos.id, cobranca.id));
    const { restauranteId } = await this.buscar(cobranca.pedidoId);
    await this.contas.usar(restauranteId, async (token, mpUserId) => {
      const tentativas = await this.mp.pagamentosDe(token, cobranca.pedidoId);
      const aprovadas = tentativas.filter((p) => p.status === 'approved').reverse();
      // Sem nenhuma aprovada, vale a situação da última tentativa.
      for (const p of aprovadas.length ? aprovadas : tentativas.slice(0, 1))
        await this.aplicarMercadoPago(cobranca.id, p, mpUserId);
    });
  }

  /** O cliente está na tela do pedido esperando: confere na hora, sem depender do aviso do Mercado Pago. */
  private async conferirDoCliente(pedidoId: string) {
    const [cobranca] = await this.db
      .select()
      .from(pagamentos)
      .where(
        and(
          eq(pagamentos.pedidoId, pedidoId),
          eq(pagamentos.gateway, 'mercado_pago'),
          inArray(pagamentos.status, ESPERANDO_PAGAMENTO),
          this.conferidoAntesDe(CONFERIR_A_CADA_MS),
        ),
      )
      .limit(1);
    if (!cobranca) return;
    await this.conferirCobranca(cobranca).catch((e: Error) =>
      this.logger.warn(`Pagamento do pedido ${pedidoId} não conferido: ${e.message}`),
    );
  }

  private conferidoAntesDe(ms: number) {
    return or(isNull(pagamentos.conferidoEm), lt(pagamentos.conferidoEm, new Date(Date.now() - ms)));
  }

  /**
   * Rede de segurança, a cada minuto: pagamentos cujo aviso não chegou, pedidos que ficaram sem pagar e estornos que o
   * gateway não concluiu.
   */
  async conferirPagamentos() {
    const antes = (ms: number) => new Date(Date.now() - ms);
    const cada = async (lista: Cobranca[], fazer: (c: Cobranca) => Promise<unknown>) => {
      for (const c of lista)
        await fazer(c).catch((e: Error) => this.logger.warn(`Conferência do pedido ${c.pedidoId}: ${e.message}`));
    };
    const doPedido = (...condicoes: Parameters<typeof and>) =>
      this.db
        .select({ cobranca: pagamentos })
        .from(pagamentos)
        .innerJoin(pedidos, eq(pagamentos.pedidoId, pedidos.id))
        .where(and(...condicoes))
        .orderBy(pagamentos.criadoEm)
        .limit(50)
        .then((linhas) => linhas.map((l) => l.cobranca));

    await cada(
      await doPedido(
        eq(pagamentos.gateway, 'mercado_pago'),
        inArray(pagamentos.status, ESPERANDO_PAGAMENTO),
        gt(pagamentos.criadoEm, antes(3 * 24 * 60 * MINUTO_MS)),
        or(
          and(gt(pagamentos.criadoEm, antes(COBRANCA_ENCERRA_MS)), this.conferidoAntesDe(2 * MINUTO_MS)),
          this.conferidoAntesDe(30 * MINUTO_MS),
        ),
      ),
      async (c) => {
        await this.conferirCobranca(c);
        const [pedido, agora] = [await this.buscar(c.pedidoId), await this.pagamentoPorId(c.id)];
        // A página venceu e ninguém pagou: o pedido sai da tela do cliente.
        if (
          pedido.status === 'aguardando_pagamento' &&
          c.criadoEm < antes(COBRANCA_ENCERRA_MS) &&
          ['pendente', 'falhou'].includes(agora.status)
        )
          await this.mudarStatus(pedido, 'cancelado', 'sistema');
      },
    );
    // A API caiu entre confirmar o pagamento e mandar o pedido para a cozinha.
    await cada(
      await doPedido(
        eq(pagamentos.status, 'paga'),
        eq(pedidos.status, 'aguardando_pagamento'),
        lt(pagamentos.pagoEm, antes(MINUTO_MS)),
      ),
      (c) => this.seguirPago(c),
    );
    await cada(
      await doPedido(
        eq(pagamentos.status, 'estorno_pendente'),
        gt(pagamentos.criadoEm, antes(180 * 24 * 60 * MINUTO_MS)),
        or(
          and(eq(pagamentos.estornoTentativas, 0), lt(pagamentos.estornoTentadoEm, antes(10 * MINUTO_MS))),
          lt(pagamentos.estornoTentadoEm, antes(6 * 60 * MINUTO_MS)),
        ),
      ),
      (c) => this.devolverPagamento(c),
    );
  }

  /**
   * Webhook do Asaas, o gateway antigo (configurado no painel do Asaas, em Integrações > Webhooks). Confere o token do cabeçalho
   * "asaas-access-token" e libera o pedido quando o Pix cai ou o cartão é aprovado; cartão recusado ou em análise
   * aparece para o cliente na tela do pedido, que pode tentar de novo. Responde 200 para tudo
   * que não é com o PedeAí: se responder erro, o Asaas para de mandar os próximos avisos.
   */
  async webhookAsaas(
    token: string | undefined,
    corpo: unknown,
  ): Promise<{ recebido: true }> {
    const esperado = this.config.asaas?.webhookToken;
    if (!esperado) throw new NotFoundException();
    if (!token || !mesmoSegredo(token, esperado))
      throw new UnauthorizedException('Token do webhook inválido.');

    const c = corpo as { event?: unknown; payment?: { id?: unknown } } | null;
    const evento = typeof c?.event === 'string' ? c.event : '';
    const gatewayId = typeof c?.payment?.id === 'string' ? c.payment.id : '';
    if (
      gatewayId &&
      (evento === 'PAYMENT_CONFIRMED' || evento === 'PAYMENT_RECEIVED')
    ) {
      try {
        await this.confirmarPagamento('asaas', gatewayId);
      } catch (e) {
        if (!(e instanceof NotFoundException)) throw e;
        this.logger.warn(
          `Webhook ${evento} de uma cobrança que não é de pedido: ${gatewayId}.`,
        );
      }
    }
    const situacao = SITUACAO_DO_CARTAO[evento];
    if (gatewayId && situacao) {
      const [mudou] = await this.db
        .update(pagamentos)
        .set({ status: situacao })
        .where(
          and(
            eq(pagamentos.gateway, 'asaas'),
            eq(pagamentos.gatewayId, gatewayId),
            // Os avisos podem chegar fora de ordem: o que já foi pago ou estornado não volta atrás.
            inArray(pagamentos.status, ['pendente', 'falhou', 'em_analise']),
          ),
        )
        .returning({ pedidoId: pagamentos.pedidoId });
      if (mudou) this.notificacoes.aoMudarPedido(await this.buscar(mudou.pedidoId));
    }
    return { recebido: true };
  }

  private readonly logger = new Logger('Pedidos');

  ehSimulado(): boolean {
    return this.gateway.nome === 'simulado';
  }

  garantirSimulado(): void {
    if (!this.ehSimulado())
      throw new ForbiddenException('Simulador de pagamento desligado.');
  }
}

function rotulo(status: StatusPedido): string {
  return (
    {
      recusado: 'recusado',
      entregue: 'entregue',
      servido: 'servido',
      cancelado: 'cancelado',
    }[status as string] ?? status
  );
}

function conferirCodigo(pedido: Pedido, codigo: string | undefined) {
  if (
    pedido.codigoEntrega &&
    codigo?.replace(/\D/g, '') !== pedido.codigoEntrega
  ) {
    throw new BadRequestException(
      'Código de entrega errado. Peça ao cliente o código que aparece no app.',
    );
  }
}

/** A posição do entregador só aparece enquanto o pedido está em rota, e só se for recente (até 10 minutos). */
/** Enquanto o pedido está no restaurante, dá para escolher ou trocar o entregador. */
const ESCOLHE_ENTREGADOR: readonly StatusPedido[] = [
  'recebido',
  'aceito',
  'em_preparo',
  'pronto',
];

function publicarEntregador(
  e:
    | {
        id: string;
        nome: string;
        telefone: string;
        marcaMoto: string | null;
        fotoUrl: string | null;
        modeloMoto: string | null;
        latitude: number | null;
        longitude: number | null;
        localizacaoEm: Date | null;
      }
    | undefined,
  status: StatusPedido,
) {
  if (!e) return null;
  const { latitude, longitude, localizacaoEm, ...resto } = e;
  const recente =
    localizacaoEm && Date.now() - localizacaoEm.getTime() < 10 * 60 * 1000;
  return {
    ...resto,
    localizacao:
      status === 'em_rota' && recente && latitude !== null && longitude !== null
        ? { latitude, longitude, em: localizacaoEm }
        : null,
  };
}

/** Compara segredos sem vazar, pelo tempo da comparação, quantos caracteres batem. */
function mesmoSegredo(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}
