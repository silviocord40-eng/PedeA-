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
  descricao: string;
}

export interface CobrancaCriada {
  gatewayId: string;
  /** Código Pix "copia e cola" (também vira o QR Code). */
  pixCopiaECola?: string;
  /** Página de pagamento com cartão, hospedada pelo gateway. */
  urlPagamento?: string;
}

/**
 * Gateway de pagamento. A versão real (Mercado Pago, Pagar.me ou Asaas) entra quando a conta
 * com CNPJ for aberta; ela deve repassar o valor do pedido direto para a conta do restaurante.
 */
export abstract class GatewayPagamento {
  abstract readonly nome: string;
  abstract criarCobranca(cobranca: NovaCobranca): Promise<CobrancaCriada>;
  abstract estornar(gatewayId: string, valorCentavos: number): Promise<void>;
}

/** Gateway de mentira para desenvolvimento: nada é cobrado de verdade. */
@Injectable()
export class GatewaySimulado extends GatewayPagamento {
  readonly nome = 'simulado';
  private readonly logger = new Logger('PagamentoSimulado');

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    const gatewayId = `sim_${randomUUID()}`;
    this.logger.log(`Cobrança ${c.forma} de ${c.valorCentavos} centavos criada para o pedido ${c.pedidoId}.`);
    return c.forma === 'pix'
      ? { gatewayId, pixCopiaECola: `PEDEAI-SIMULADO-PIX-${gatewayId}` }
      : { gatewayId, urlPagamento: `https://pagamento-simulado.pedeai.invalid/${gatewayId}` };
  }

  async estornar(gatewayId: string, valorCentavos: number): Promise<void> {
    this.logger.log(`Estorno de ${valorCentavos} centavos da cobrança ${gatewayId}.`);
  }
}
