import { Injectable } from '@nestjs/common';
import { filter, map, type Observable, Subject } from 'rxjs';

/**
 * Avisos ao vivo para o painel de pedidos: cada mudança num pedido sai aqui,
 * e a tela de pedidos do restaurante, conectada em /restaurantes/meu/pedidos/ao-vivo, recarrega na hora.
 * Fica na memória do servidor (uma instância só, como na publicação atual).
 */
@Injectable()
export class AvisosPedidos {
  private readonly avisos = new Subject<{ restauranteId: string; pedidoId: string }>();

  emitir(restauranteId: string, pedidoId: string) {
    this.avisos.next({ restauranteId, pedidoId });
  }

  /** Ids dos pedidos que mudaram neste restaurante. */
  doRestaurante(restauranteId: string): Observable<string> {
    return this.avisos.pipe(
      filter((a) => a.restauranteId === restauranteId),
      map((a) => a.pedidoId),
    );
  }
}
