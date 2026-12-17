import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { DespesasModule } from '../despesas/despesas.module.js';
import { AvaliacoesController, MetricasController, MinhasComissoesController } from './metricas.controller.js';
import { MetricasService } from './metricas.service.js';

@Module({
  imports: [AuthModule, CardapioModule, DespesasModule],
  controllers: [MetricasController, AvaliacoesController, MinhasComissoesController],
  providers: [MetricasService],
})
export class MetricasModule {}
