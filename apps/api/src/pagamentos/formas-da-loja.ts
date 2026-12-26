import type { restaurantes } from '../db/schema.js';
import type { GatewayPagamento } from './gateway.js';

type Loja = Pick<typeof restaurantes.$inferSelect, 'contaGateway' | 'recebeOnline' | 'recebeNaEntrega'>;
type Gateway = Pick<GatewayPagamento, 'nome' | 'exigeContaRecebedor'>;

/** A loja já pode receber pelo app: tem conta de recebimento, ou os pagamentos são simulados. */
export const podeReceberOnline = (loja: Loja, gateway: Gateway) =>
  !gateway.exigeContaRecebedor || loja.contaGateway === gateway.nome;

/**
 * Como o cliente pode pagar nesta loja: pelo app, na entrega (ou retirada), os dois, ou nenhum enquanto o dono não
 * escolher (loja nova começa assim, sem receber pedidos de entrega e retirada). Se o dono escolheu só pelo app e a loja
 * não pode receber por ele (perdeu a conexão, por exemplo), o pagamento na entrega vale no lugar, para ela não parar.
 */
export function formasDaLoja(loja: Loja, gateway: Gateway) {
  const online = loja.recebeOnline && podeReceberOnline(loja, gateway);
  return { online, naEntrega: loja.recebeNaEntrega || (loja.recebeOnline && !online) };
}
