import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { GatewayAsaas } from './gateway-asaas.js';
import { GatewayPagamento, GatewaySimulado } from './gateway.js';

@Module({
  providers: [
    {
      provide: GatewayPagamento,
      inject: [CONFIG],
      useFactory: (config: Config): GatewayPagamento =>
        config.gatewayPagamento === 'asaas' && config.asaas ? new GatewayAsaas(config.asaas) : new GatewaySimulado(),
    },
  ],
  exports: [GatewayPagamento],
})
export class PagamentosModule {}
