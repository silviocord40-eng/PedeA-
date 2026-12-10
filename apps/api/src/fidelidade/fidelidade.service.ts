import { Inject, Injectable } from '@nestjs/common';
import { type SaldoFidelidade, saldoFidelidade } from '@pedeai/shared';
import { and, asc, eq, isNotNull, notInArray, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { itensCardapio, itensPedido, pedidos } from '../db/schema.js';

/**
 * Programa de fidelidade: o dono escolhe, em cada produto, quantas unidades o cliente compra para
 * ganhar 1 grátis. Contam as unidades pagas em pedidos entregues; o brinde entra sozinho no próximo
 * pedido do produto (regras em @pedeai/shared).
 */
@Injectable()
export class FidelidadeService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Produtos da loja que estão no programa. */
  async produtos(restauranteId: string) {
    return this.db
      .select({
        itemId: itensCardapio.id,
        nome: itensCardapio.nome,
        fotoUrl: itensCardapio.fotoUrl,
        meta: itensCardapio.fidelidadeMeta,
      })
      .from(itensCardapio)
      .where(and(eq(itensCardapio.restauranteId, restauranteId), isNotNull(itensCardapio.fidelidadeMeta)))
      .orderBy(asc(itensCardapio.nome)) as Promise<
      { itemId: string; nome: string; fotoUrl: string | null; meta: number }[]
    >;
  }

  /** Unidades pagas (pedidos entregues) e brindes usados (pedidos não cancelados) de cada cliente, por item. */
  private async contagem(restauranteId: string, clienteId?: string) {
    return this.db
      .select({
        clienteId: pedidos.clienteId,
        itemId: itensPedido.itemId,
        compradas: sql<number>`coalesce(sum(case when not ${itensPedido.brinde} and ${pedidos.status} = 'entregue' then ${itensPedido.quantidade} else 0 end), 0)::int`,
        usados: sql<number>`coalesce(sum(case when ${itensPedido.brinde} then ${itensPedido.quantidade} else 0 end), 0)::int`,
      })
      .from(itensPedido)
      .innerJoin(pedidos, eq(pedidos.id, itensPedido.pedidoId))
      .where(
        and(
          eq(pedidos.restauranteId, restauranteId),
          clienteId ? eq(pedidos.clienteId, clienteId) : isNotNull(pedidos.clienteId),
          isNotNull(itensPedido.itemId),
          notInArray(pedidos.status, ['cancelado', 'recusado']),
        ),
      )
      .groupBy(pedidos.clienteId, itensPedido.itemId);
  }

  /** Saldo do cliente em cada produto do programa da loja. */
  async doCliente(restauranteId: string, clienteId: string) {
    const [produtos, contagem] = await Promise.all([
      this.produtos(restauranteId),
      this.contagem(restauranteId, clienteId),
    ]);
    return produtos.map((p) => {
      const c = contagem.find((x) => x.itemId === p.itemId);
      return {
        ...p,
        ...saldoFidelidade(p.meta, c?.compradas ?? 0, c?.usados ?? 0),
      };
    });
  }

  /** Brindes que o cliente pode usar agora, por item. */
  async disponiveis(restauranteId: string, clienteId: string): Promise<Map<string, number>> {
    const saldos = await this.doCliente(restauranteId, clienteId);
    return new Map(saldos.filter((s) => s.disponiveis > 0).map((s) => [s.itemId, s.disponiveis]));
  }

  /** Para o painel: cada produto do programa, quantos clientes participam, brindes a usar e já usados. */
  async resumo(restauranteId: string) {
    const [produtos, contagem] = await Promise.all([this.produtos(restauranteId), this.contagem(restauranteId)]);
    return produtos.map((p) => {
      const saldos: SaldoFidelidade[] = contagem
        .filter((c) => c.itemId === p.itemId && c.compradas > 0)
        .map((c) => saldoFidelidade(p.meta, c.compradas, c.usados));
      return {
        ...p,
        clientes: saldos.length,
        brindesAUsar: saldos.reduce((t, s) => t + s.disponiveis, 0),
        brindesUsados: contagem.filter((c) => c.itemId === p.itemId).reduce((t, c) => t + c.usados, 0),
      };
    });
  }
}
