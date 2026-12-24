import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

import type { FormaPagamento as Forma } from '@pedeai/shared';

export type FormaPagamento = Forma;
/** Formas cobradas pelo gateway (pagas pelo app). */
export type FormaOnline = 'pix' | 'cartao';

export interface NovaCobranca {
  pedidoId: string;
  valorCentavos: number;
  forma: FormaOnline;
  /** Loja que recebe o valor do pedido, na conta dela. */
  restaurante: { id: string; nome: string };
  nomePagador: string;
}

export interface CobrancaCriada {
  gatewayId: string;
  /** Código Pix "copia e cola". */
  pixCopiaECola?: string;
  /** Página de pagamento do gateway. */
  urlPagamento?: string;
}

export interface Estorno {
  /** Registro da cobrança no PedeAí. */
  id: string;
  restauranteId: string;
  gatewayId: string;
  /** Pagamento dentro da cobrança, quando o gateway separa os dois (Mercado Pago). */
  gatewayPagamentoId: string | null;
  valorCentavos: number;
  /** Quantas vezes o gateway já recusou este estorno. */
  tentativas: number;
}

/** O gateway recusou ou não respondeu. A mensagem pode ser mostrada para quem está usando o app. */
export class ErroGateway extends Error {
  constructor(
    mensagem: string,
    /** O gateway respondeu que não (e não que estava fora do ar): repetir igual não adianta. */
    readonly recusado = false,
  ) {
    super(mensagem);
  }
}

/**
 * Gateway de pagamento. O valor de cada pedido pago pelo app vai direto para a conta do restaurante; o PedeAí não
 * fica com o dinheiro dos pedidos.
 */
export abstract class GatewayPagamento {
  abstract readonly nome: string;
  /** Só há pagamento pelo app para lojas com conta de recebimento. */
  abstract readonly exigeContaRecebedor: boolean;
  /** O cliente escolhe entre Pix e cartão na página do gateway, e não no carrinho. */
  abstract readonly formaNaPagina: boolean;
  abstract criarCobranca(cobranca: NovaCobranca): Promise<CobrancaCriada>;
  /** Termina quando o dinheiro voltou; ErroGateway se ainda não foi possível. */
  abstract estornar(estorno: Estorno): Promise<void>;
}

/** Gateway de mentira para desenvolvimento: nada é cobrado de verdade. */
@Injectable()
export class GatewaySimulado extends GatewayPagamento {
  readonly nome = 'simulado';
  readonly exigeContaRecebedor = false;
  readonly formaNaPagina = false;
  private readonly logger = new Logger('PagamentoSimulado');

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    const gatewayId = `sim_${randomUUID()}`;
    this.logger.log(`Cobrança ${c.forma} de ${c.valorCentavos} centavos criada para o pedido ${c.pedidoId}.`);
    return c.forma === 'pix'
      ? { gatewayId, pixCopiaECola: `PEDEAI-SIMULADO-PIX-${gatewayId}` }
      : { gatewayId, urlPagamento: `https://pagamento-simulado.pedeai.invalid/${gatewayId}` };
  }

  async estornar(e: Estorno): Promise<void> {
    this.logger.log(`Estorno de ${e.valorCentavos} centavos da cobrança ${e.gatewayId}.`);
  }
}
