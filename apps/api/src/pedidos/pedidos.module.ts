import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { EntregadoresModule } from '../entregadores/entregadores.module.js';
import { PagamentosModule } from '../pagamentos/pagamentos.module.js';
import {
  ClientePedidosController,
  EntregadorController,
  MesaPublicaController,
  PagamentosController,
  RestaurantePedidosController,
} from './pedidos.controller.js';
import { PedidosService } from './pedidos.service.js';

@Module({
  imports: [AuthModule, CardapioModule, EntregadoresModule, PagamentosModule],
  controllers: [ClientePedidosController, EntregadorController, RestaurantePedidosController, MesaPublicaController, PagamentosController],
  providers: [PedidosService],
})
export class PedidosModule {}
