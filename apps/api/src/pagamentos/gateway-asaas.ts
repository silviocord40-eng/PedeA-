import { Logger } from '@nestjs/common';
import { ErroGateway } from './gateway.js';

export interface ConfigAsaas {
  apiKey: string;
  ambiente: 'sandbox' | 'producao';
  /** Token que o Asaas manda no cabeçalho "asaas-access-token" de cada webhook. */
  webhookToken: string;
}

/**
 * Asaas: o gateway que o PedeAí usou até dezembro de 2026. Não cria mais cobranças; fica só para receber os avisos e
 * devolver o dinheiro dos pedidos que foram cobrados por ele. Estornos desfazem o repasse para a loja sozinhos.
 */
export class AsaasAntigo {
  private readonly logger = new Logger('Asaas');
  private readonly base: string;

  constructor(
    private readonly config: ConfigAsaas,
    private readonly http: typeof fetch = fetch,
  ) {
    this.base = config.ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
  }

  async estornar(gatewayId: string, valorCentavos: number): Promise<void> {
    let res: Response;
    try {
      res = await this.http(`${this.base}/payments/${gatewayId}/refund`, {
        method: 'POST',
        headers: {
          access_token: this.config.apiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'PedeAi',
        },
        body: JSON.stringify({ value: valorCentavos / 100, description: 'Pedido cancelado no PedeAí' }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      this.logger.error(`Estorno de ${gatewayId} falhou: ${(e as Error).message}`);
      throw new ErroGateway('O Asaas não respondeu.');
    }
    if (res.ok) return;
    const dados = (await res.json().catch(() => ({}))) as { errors?: { description?: string }[] };
    const motivo = dados.errors?.map((e) => e.description).filter(Boolean).join(' ') || `HTTP ${res.status}`;
    this.logger.error(`Estorno de ${gatewayId}: ${motivo}`);
    throw new ErroGateway(`O Asaas não devolveu: ${motivo}`);
  }
}
