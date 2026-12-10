import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { PagamentosModule } from '../pagamentos/pagamentos.module.js';
import { RecebimentoService } from './recebimento.service.js';
import { AdminRestaurantesController, RestaurantesController } from './restaurantes.controller.js';
import { RestaurantesService } from './restaurantes.service.js';

@Module({
  imports: [AuthModule, CardapioModule, PagamentosModule],
  controllers: [RestaurantesController, AdminRestaurantesController],
  providers: [RestaurantesService, RecebimentoService],
})
export class RestaurantesModule {}
