import { Inject, Injectable } from '@nestjs/common';
import { type SaldoFidelidade, saldoFidelidade, STATUS_A_CAMINHO_FIDELIDADE } from '@pedeai/shared';
import { and, asc, eq, isNotNull, notInArray, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { itensCardapio, itensPedido, pedidos, restaurantes } from '../db/schema.js';

/** Unidades pagas em pedidos de entrega ou retirada que ainda não chegaram ao cliente. */
const aCaminho = sql<number>`coalesce(sum(case when not ${itensPedido.brinde} and ${pedidos.modo} <> 'mesa' and ${pedidos.status} in (${sql.join(
  STATUS_A_CAMINHO_FIDELIDADE.map((s) => sql`${s}`),
  sql`, `,
)}) then ${itensPedido.quantidade} else 0 end), 0)::int`;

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
        aCaminho,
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
        ...saldoFidelidade(p.meta, c?.compradas ?? 0, c?.usados ?? 0, c?.aCaminho ?? 0),
      };
    });
  }

  /**
   * "Minha fidelidade": os programas de todas as lojas em que o cliente já comprou algum produto
   * do programa, tem um a caminho ou tem brinde a usar, agrupados por loja.
   */
  async todosDoCliente(clienteId: string) {
    const contagem = await this.db
      .select({
        restauranteId: pedidos.restauranteId,
        restaurante: restaurantes.nome,
        slug: restaurantes.slug,
        logoUrl: restaurantes.logoUrl,
        itemId: itensCardapio.id,
        nome: itensCardapio.nome,
        fotoUrl: itensCardapio.fotoUrl,
        meta: itensCardapio.fidelidadeMeta,
        compradas: sql<number>`coalesce(sum(case when not ${itensPedido.brinde} and ${pedidos.status} = 'entregue' then ${itensPedido.quantidade} else 0 end), 0)::int`,
        usados: sql<number>`coalesce(sum(case when ${itensPedido.brinde} then ${itensPedido.quantidade} else 0 end), 0)::int`,
        aCaminho,
      })
      .from(itensPedido)
      .innerJoin(pedidos, eq(pedidos.id, itensPedido.pedidoId))
      .innerJoin(itensCardapio, eq(itensCardapio.id, itensPedido.itemId))
      .innerJoin(restaurantes, eq(restaurantes.id, pedidos.restauranteId))
      .where(
        and(
          eq(pedidos.clienteId, clienteId),
          isNotNull(itensCardapio.fidelidadeMeta),
          notInArray(pedidos.status, ['cancelado', 'recusado']),
        ),
      )
      .groupBy(
        pedidos.restauranteId,
        restaurantes.nome,
        restaurantes.slug,
        restaurantes.logoUrl,
        itensCardapio.id,
        itensCardapio.nome,
        itensCardapio.fotoUrl,
        itensCardapio.fidelidadeMeta,
      )
      .orderBy(asc(restaurantes.nome), asc(itensCardapio.nome));

    const lojas = new Map<
      string,
      { restauranteId: string; restaurante: string; slug: string | null; logoUrl: string | null; produtos: unknown[] }
    >();
    for (const c of contagem) {
      const saldo = saldoFidelidade(c.meta!, c.compradas, c.usados, c.aCaminho);
      if (c.compradas === 0 && saldo.disponiveis === 0 && saldo.aCaminho === 0) continue;
      const loja = lojas.get(c.restauranteId) ?? {
        restauranteId: c.restauranteId,
        restaurante: c.restaurante,
        slug: c.slug,
        logoUrl: c.logoUrl,
        produtos: [],
      };
      loja.produtos.push({ itemId: c.itemId, nome: c.nome, fotoUrl: c.fotoUrl, ...saldo });
      lojas.set(c.restauranteId, loja);
    }
    return [...lojas.values()];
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
