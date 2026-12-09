import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { MetricasController } from './metricas.controller.js';
import { MetricasService } from './metricas.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [MetricasController],
  providers: [MetricasService],
})
export class MetricasModule {}
