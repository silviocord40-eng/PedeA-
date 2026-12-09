import { Module } from '@nestjs/common';
import { GatewayPagamento, GatewaySimulado } from './gateway.js';

@Module({
  providers: [{ provide: GatewayPagamento, useClass: GatewaySimulado }],
  exports: [GatewayPagamento],
})
export class PagamentosModule {}
