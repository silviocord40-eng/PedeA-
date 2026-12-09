import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { EntregadoresController } from './entregadores.controller.js';
import { EntregadoresService } from './entregadores.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [EntregadoresController],
  providers: [EntregadoresService],
  exports: [EntregadoresService],
})
export class EntregadoresModule {}
