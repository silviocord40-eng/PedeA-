import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { GatewayPagamento } from '../pagamentos/gateway.js';
import { PedidosService } from './pedidos.service.js';

const MINUTO_MS = 60_000;

/** Liga a conferência dos pagamentos quando a API cobra de verdade. */
@Injectable()
export class ConferenciaPagamentos implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('ConferenciaPagamentos');
  private relogio?: NodeJS.Timeout;
  private conferindo = false;

  constructor(
    private readonly pedidos: PedidosService,
    private readonly gateway: GatewayPagamento,
  ) {}

  onApplicationBootstrap() {
    if (this.gateway.nome === 'simulado') return;
    this.relogio = setInterval(() => void this.conferir(), MINUTO_MS);
    this.relogio.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.relogio);
  }

  private async conferir() {
    if (this.conferindo) return;
    this.conferindo = true;
    try {
      await this.pedidos.conferirPagamentos();
    } catch (e) {
      this.logger.error(`Pagamentos não conferidos: ${(e as Error).message}`);
    } finally {
      this.conferindo = false;
    }
  }
}
