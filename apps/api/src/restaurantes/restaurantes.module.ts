import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { AdminRestaurantesController, RestaurantesController } from './restaurantes.controller.js';
import { RestaurantesService } from './restaurantes.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [RestaurantesController, AdminRestaurantesController],
  providers: [RestaurantesService],
})
export class RestaurantesModule {}
