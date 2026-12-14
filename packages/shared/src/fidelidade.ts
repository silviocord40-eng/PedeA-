/**
 * Programa de fidelidade do restaurante: em cada produto, o dono escolhe quantas unidades o cliente
 * precisa comprar para ganhar 1 unidade grátis (ex.: a cada 10 pizzas, a 11ª é por conta da casa).
 *
 * Contam as unidades compradas em pedidos de delivery ou retirada já entregues, feitos com a conta do
 * cliente. O brinde entra sozinho no próximo pedido do produto: o item sai de graça e só os adicionais
 * são cobrados.
 */

export const FIDELIDADE_MINIMO = 2;
export const FIDELIDADE_MAXIMO = 100;

export interface SaldoFidelidade {
  /** Unidades a comprar para ganhar 1 grátis. */
  meta: number;
  /** Unidades já compradas rumo ao próximo brinde (0 até meta - 1). */
  progresso: number;
  /** Quantas faltam para o próximo brinde. */
  faltam: number;
  /** Brindes ganhos e ainda não usados. */
  disponiveis: number;
  /**
   * Unidades em pedidos já feitos e ainda não entregues (pagos ou com pagamento na entrega).
   * Aparecem para o cliente acompanhar na hora em que pede, e passam a contar quando o pedido é entregue.
   */
  aCaminho: number;
}

/**
 * Saldo do cliente em um produto.
 * @param compradas unidades pagas em pedidos entregues
 * @param usados brindes já usados (em pedidos que não foram cancelados nem recusados)
 * @param aCaminho unidades em pedidos feitos e ainda não entregues
 */
export function saldoFidelidade(meta: number, compradas: number, usados: number, aCaminho = 0): SaldoFidelidade {
  const ganhos = Math.floor(compradas / meta);
  const progresso = compradas - ganhos * meta;
  return { meta, progresso, faltam: meta - progresso, disponiveis: Math.max(0, ganhos - usados), aCaminho };
}

/** Status em que o pedido já foi feito (e pago, se for pelo app) mas ainda não chegou ao cliente. */
export const STATUS_A_CAMINHO_FIDELIDADE = ['pago', 'recebido', 'aceito', 'em_preparo', 'pronto', 'em_rota'] as const;

/** "Compre 10, ganhe 1 grátis". */
export function textoFidelidade(meta: number): string {
  return `Compre ${meta}, ganhe 1 grátis`;
}
