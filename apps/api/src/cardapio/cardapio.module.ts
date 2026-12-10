import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PagamentosModule } from '../pagamentos/pagamentos.module.js';
import { CardapioPublicoController, MeuCardapioController } from './cardapio.controller.js';
import { CardapioService } from './cardapio.service.js';

@Module({
  imports: [AuthModule, PagamentosModule],
  controllers: [MeuCardapioController, CardapioPublicoController],
  providers: [CardapioService],
  exports: [CardapioService],
})
export class CardapioModule {}
