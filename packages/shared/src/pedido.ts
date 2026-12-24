/**
 * Ciclo de vida de um pedido no PedeAí.
 *
 * Quatro modos:
 * - delivery: o cliente paga pelo app (Pix ou crédito) antes de o restaurante ver o pedido, e o pedido pago
 *   vai direto para a cozinha (o restaurante não precisa aceitar: se não puder fazer, cancela com estorno);
 *   ou paga na entrega (dinheiro ou débito na maquininha), e o pedido chega na hora para o restaurante aceitar;
 *   o entregador é da equipe do próprio restaurante.
 * - retirada: igual ao delivery, mas o cliente busca o pedido na loja.
 * - mesa: o cliente pede pelo QR Code da mesa e paga fora do app
 *   (no caixa ou na maquininha do garçom).
 * - balcao: a equipe lança a venda de quem pede no balcão; o cliente paga no caixa.
 */

export type ModoPedido = 'delivery' | 'retirada' | 'mesa' | 'balcao';

/** Mesa e balcão: paga-se no caixa ou na maquininha, nunca pelo app. */
export const pagaNoLocal = (modo: ModoPedido) => modo === 'mesa' || modo === 'balcao';

export type StatusPedido =
  | 'aguardando_pagamento'
  | 'pago'
  | 'recebido'
  | 'aceito'
  | 'recusado'
  | 'em_preparo'
  | 'pronto'
  | 'em_rota'
  | 'entregue'
  | 'servido'
  | 'cancelado';

export type Ator = 'cliente' | 'restaurante' | 'entregador' | 'admin' | 'sistema';

interface Transicao {
  de: StatusPedido;
  para: StatusPedido;
  atores: readonly Ator[];
}

const RECEBIDO_PAGA_NA_ENTREGA: readonly Transicao[] = [
  // O pedido vai sozinho para a cozinha; o restaurante ainda aceita os que ficaram em "recebido" de antes.
  { de: 'recebido', para: 'aceito', atores: ['restaurante', 'sistema'] },
  { de: 'recebido', para: 'recusado', atores: ['restaurante'] },
  { de: 'recebido', para: 'cancelado', atores: ['cliente', 'restaurante', 'admin'] },
];

/**
 * Formas de pagamento: pix e cartao (crédito) são pagos pelo app; pix_entrega, credito_entrega, debito e dinheiro,
 * na entrega ou na retirada.
 */
export type FormaPagamento = 'pix' | 'cartao' | 'pix_entrega' | 'credito_entrega' | 'debito' | 'dinheiro';
export const FORMAS_PAGAMENTO: readonly FormaPagamento[] = [
  'pix',
  'cartao',
  'pix_entrega',
  'credito_entrega',
  'debito',
  'dinheiro',
];
const NA_ENTREGA: readonly (FormaPagamento | null | undefined)[] = ['pix_entrega', 'credito_entrega', 'debito', 'dinheiro'];
export const pagaNaEntrega = (forma: FormaPagamento | null | undefined) => NA_ENTREGA.includes(forma);

const TRANSICOES: Record<ModoPedido, readonly Transicao[]> = {
  delivery: [
    { de: 'aguardando_pagamento', para: 'pago', atores: ['sistema'] },
    { de: 'aguardando_pagamento', para: 'cancelado', atores: ['cliente', 'sistema'] },
    // O sistema manda o pedido pago direto para a cozinha; o restaurante ainda aceita os que ficaram em "pago" de antes.
    { de: 'pago', para: 'aceito', atores: ['restaurante', 'sistema'] },
    { de: 'pago', para: 'recusado', atores: ['restaurante'] },
    { de: 'pago', para: 'cancelado', atores: ['restaurante', 'admin'] },
    // Pagamento na entrega (dinheiro ou débito): o pedido chega ao restaurante já como recebido.
    ...RECEBIDO_PAGA_NA_ENTREGA,
    { de: 'aceito', para: 'em_preparo', atores: ['restaurante'] },
    { de: 'aceito', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'em_preparo', para: 'pronto', atores: ['restaurante'] },
    { de: 'em_preparo', para: 'cancelado', atores: ['restaurante', 'admin'] },
    // Só o entregador marca que saiu para entrega, pelo app dele. O restaurante ainda pode confirmar a entrega com o código.
    { de: 'pronto', para: 'em_rota', atores: ['entregador'] },
    { de: 'em_rota', para: 'entregue', atores: ['entregador', 'restaurante'] },
  ],
  retirada: [
    { de: 'aguardando_pagamento', para: 'pago', atores: ['sistema'] },
    { de: 'aguardando_pagamento', para: 'cancelado', atores: ['cliente', 'sistema'] },
    // O sistema manda o pedido pago direto para a cozinha; o restaurante ainda aceita os que ficaram em "pago" de antes.
    { de: 'pago', para: 'aceito', atores: ['restaurante', 'sistema'] },
    { de: 'pago', para: 'recusado', atores: ['restaurante'] },
    { de: 'pago', para: 'cancelado', atores: ['restaurante', 'admin'] },
    // Pagamento na retirada (dinheiro ou débito).
    ...RECEBIDO_PAGA_NA_ENTREGA,
    { de: 'aceito', para: 'em_preparo', atores: ['restaurante'] },
    { de: 'aceito', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'em_preparo', para: 'pronto', atores: ['restaurante'] },
    { de: 'em_preparo', para: 'cancelado', atores: ['restaurante', 'admin'] },
    // O cliente buscou na loja.
    { de: 'pronto', para: 'entregue', atores: ['restaurante'] },
  ],
  mesa: [
    // O pedido da mesa vai sozinho para a cozinha; o restaurante ainda aceita os que ficaram em "recebido" de antes.
    { de: 'recebido', para: 'aceito', atores: ['restaurante', 'sistema'] },
    { de: 'recebido', para: 'recusado', atores: ['restaurante'] },
    { de: 'recebido', para: 'cancelado', atores: ['cliente', 'restaurante', 'admin'] },
    { de: 'aceito', para: 'em_preparo', atores: ['restaurante'] },
    { de: 'aceito', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'em_preparo', para: 'pronto', atores: ['restaurante'] },
    { de: 'em_preparo', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'pronto', para: 'servido', atores: ['restaurante'] },
  ],
  balcao: [
    { de: 'recebido', para: 'aceito', atores: ['restaurante', 'sistema'] },
    { de: 'recebido', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'aceito', para: 'em_preparo', atores: ['restaurante'] },
    { de: 'aceito', para: 'cancelado', atores: ['restaurante', 'admin'] },
    { de: 'em_preparo', para: 'pronto', atores: ['restaurante'] },
    { de: 'em_preparo', para: 'cancelado', atores: ['restaurante', 'admin'] },
    // O cliente pegou o pedido no balcão.
    { de: 'pronto', para: 'entregue', atores: ['restaurante'] },
  ],
};

/** Status em que um pedido nasce, conforme o modo. */
export function statusInicial(modo: ModoPedido, forma?: FormaPagamento | null): StatusPedido {
  return pagaNoLocal(modo) || pagaNaEntrega(forma) ? 'recebido' : 'aguardando_pagamento';
}

/** Status a partir dos quais o pedido não muda mais. */
export function statusFinal(status: StatusPedido): boolean {
  return ['recusado', 'entregue', 'servido', 'cancelado'].includes(status);
}

/** Próximos status possíveis para um ator, a partir do status atual. */
export function proximosStatus(modo: ModoPedido, de: StatusPedido, ator: Ator): StatusPedido[] {
  return TRANSICOES[modo].filter((t) => t.de === de && t.atores.includes(ator)).map((t) => t.para);
}

export function podeTransicionar(
  modo: ModoPedido,
  de: StatusPedido,
  para: StatusPedido,
  ator: Ator,
): boolean {
  return proximosStatus(modo, de, ator).includes(para);
}

export class TransicaoInvalidaError extends Error {
  constructor(
    readonly modo: ModoPedido,
    readonly de: StatusPedido,
    readonly para: StatusPedido,
    readonly ator: Ator,
  ) {
    super(`Pedido de ${modo}: ${ator} não pode mudar o status de "${de}" para "${para}".`);
    this.name = 'TransicaoInvalidaError';
  }
}

/** Valida a mudança de status e devolve o novo status, ou lança TransicaoInvalidaError. */
export function transicionar(
  modo: ModoPedido,
  de: StatusPedido,
  para: StatusPedido,
  ator: Ator,
): StatusPedido {
  if (!podeTransicionar(modo, de, para, ator)) {
    throw new TransicaoInvalidaError(modo, de, para, ator);
  }
  return para;
}

/**
 * Indica se a mudança exige estorno ao cliente: só no que foi pago pelo app (delivery e retirada),
 * quando o pedido já estava pago e é recusado ou cancelado.
 */
export function exigeEstorno(modo: ModoPedido, de: StatusPedido, para: StatusPedido): boolean {
  if (pagaNoLocal(modo)) return false;
  if (para !== 'recusado' && para !== 'cancelado') return false;
  return de !== 'aguardando_pagamento';
}

/** Gera o código de 4 dígitos que o cliente informa ao entregador. */
export function gerarCodigoEntrega(aleatorio: () => number = Math.random): string {
  return Math.floor(aleatorio() * 10_000)
    .toString()
    .padStart(4, '0');
}

export function codigoEntregaConfere(esperado: string, informado: string): boolean {
  return esperado === informado.trim();
}

/**
 * O que só a cozinha (o acesso "Painel da cozinha") faz com um pedido: começar o preparo e marcar como pronto.
 * Quem tem só o acesso "Pedidos" não muda esses status; aceitar, recusar, despachar, entregar e cancelar ficam com ele.
 */
export const STATUS_DA_COZINHA: readonly StatusPedido[] = ['em_preparo', 'pronto'];
