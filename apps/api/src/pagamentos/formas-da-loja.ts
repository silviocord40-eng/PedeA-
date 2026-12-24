import type { restaurantes } from '../db/schema.js';
import type { GatewayPagamento } from './gateway.js';

type Loja = Pick<typeof restaurantes.$inferSelect, 'contaGateway' | 'recebeOnline' | 'recebeNaEntrega'>;
type Gateway = Pick<GatewayPagamento, 'nome' | 'exigeContaRecebedor'>;

/** A loja já pode receber pelo app: tem conta de recebimento, ou os pagamentos são simulados. */
export const podeReceberOnline = (loja: Loja, gateway: Gateway) =>
  !gateway.exigeContaRecebedor || loja.contaGateway === gateway.nome;

/**
 * Como o cliente pode pagar nesta loja: pelo app, na entrega (ou retirada) ou os dois. Nunca fica sem nenhuma:
 * se a loja não pode receber pelo app, o pagamento na entrega vale mesmo que esteja desligado.
 */
export function formasDaLoja(loja: Loja, gateway: Gateway) {
  const online = loja.recebeOnline && podeReceberOnline(loja, gateway);
  return { online, naEntrega: loja.recebeNaEntrega || !online };
}
