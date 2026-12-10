import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import {
  FidelidadeClienteController,
  MinhaFidelidadeClienteController,
  MinhaFidelidadeController,
} from './fidelidade.controller.js';
import { FidelidadeService } from './fidelidade.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [MinhaFidelidadeController, FidelidadeClienteController, MinhaFidelidadeClienteController],
  providers: [FidelidadeService],
  exports: [FidelidadeService],
})
export class FidelidadeModule {}
