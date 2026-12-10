import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { DespesasController } from './despesas.controller.js';
import { DespesasService } from './despesas.service.js';
import { FornecedoresController } from './fornecedores.controller.js';
import { FornecedoresService } from './fornecedores.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [DespesasController, FornecedoresController],
  providers: [DespesasService, FornecedoresService],
  exports: [DespesasService],
})
export class DespesasModule {}
