import { Injectable } from '@nestjs/common';
import { filter, map, type Observable, Subject } from 'rxjs';

interface Aviso {
  restauranteId: string;
  pedidoId: string;
  clienteId?: string | null;
}

/**
 * Avisos ao vivo dos pedidos: cada mudança num pedido sai aqui. A tela de pedidos do restaurante,
 * conectada em /restaurantes/meu/pedidos/ao-vivo, e as telas do cliente (acompanhar o pedido e a
 * fidelidade), conectadas em /pedidos/ao-vivo, recarregam na hora.
 * Fica na memória do servidor (uma instância só, como na publicação atual).
 */
@Injectable()
export class AvisosPedidos {
  private readonly avisos = new Subject<Aviso>();

  emitir(restauranteId: string, pedidoId: string, clienteId?: string | null) {
    this.avisos.next({ restauranteId, pedidoId, clienteId });
  }

  /** Ids dos pedidos que mudaram neste restaurante. */
  doRestaurante(restauranteId: string): Observable<string> {
    return this.avisos.pipe(
      filter((a) => a.restauranteId === restauranteId),
      map((a) => a.pedidoId),
    );
  }

  /** Pedidos do cliente que mudaram (pedido novo, pagamento, status), com a loja de cada um. */
  doCliente(clienteId: string): Observable<{ pedidoId: string; restauranteId: string }> {
    return this.avisos.pipe(
      filter((a) => !!a.clienteId && a.clienteId === clienteId),
      map((a) => ({ pedidoId: a.pedidoId, restauranteId: a.restauranteId })),
    );
  }
}
