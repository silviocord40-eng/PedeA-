import type { StatusPedido } from './pedido.js';

/** Atendimento das mesas: o cliente pede pelo QR Code (digital) ou o garçom anota e lança no painel (manual). */
export type CardapioMesa = 'digital' | 'manual';

/**
 * Como está a mesa, para o painel das mesas:
 * - livre: sem conta aberta;
 * - em_andamento: algum pedido ainda não foi servido;
 * - ocupada: tudo servido, a mesa está consumindo;
 * - pediu_conta: o cliente pediu para fechar a comanda.
 */
export type SituacaoMesa = 'livre' | 'em_andamento' | 'ocupada' | 'pediu_conta';

const ENCERRADOS: StatusPedido[] = ['recusado', 'entregue', 'servido', 'cancelado'];

export function situacaoDaMesa(
  conta: { fechamentoPedidoEm: Date | string | null; pedidos: { status: StatusPedido }[] } | null,
): SituacaoMesa {
  if (!conta) return 'livre';
  if (conta.fechamentoPedidoEm) return 'pediu_conta';
  if (conta.pedidos.some((p) => !ENCERRADOS.includes(p.status))) return 'em_andamento';
  return 'ocupada';
}
