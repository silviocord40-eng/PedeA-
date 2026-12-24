import { Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { ContasMercadoPago } from './contas-mercado-pago.js';
import { AsaasAntigo } from './gateway-asaas.js';
import { GatewayMercadoPago } from './gateway-mercado-pago.js';
import { GatewayPagamento, GatewaySimulado } from './gateway.js';
import { HttpMercadoPago, MercadoPago } from './mercado-pago.js';

@Module({
  providers: [
    HttpMercadoPago,
    MercadoPago,
    ContasMercadoPago,
    GatewayMercadoPago,
    {
      provide: GatewayPagamento,
      inject: [CONFIG, GatewayMercadoPago],
      useFactory: (config: Config, mercadoPago: GatewayMercadoPago): GatewayPagamento =>
        config.gatewayPagamento === 'mercado_pago' ? mercadoPago : new GatewaySimulado(),
    },
    {
      provide: AsaasAntigo,
      inject: [CONFIG],
      useFactory: (config: Config) => (config.asaas ? new AsaasAntigo(config.asaas) : null),
    },
  ],
  exports: [GatewayPagamento, MercadoPago, ContasMercadoPago, AsaasAntigo],
})
export class PagamentosModule {}
