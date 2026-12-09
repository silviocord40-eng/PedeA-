import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { MetricasService, type ModoFiltro } from './metricas.service.js';

/** Métricas financeiras do restaurante. Ex.: /restaurantes/meu/metricas?de=2026-12-01&ate=2026-12-31&modo=delivery */
@Controller('restaurantes/meu/metricas')
@UseGuards(AutenticadoGuard)
export class MetricasController {
  constructor(
    private readonly metricas: MetricasService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async ver(
    @UsuarioAtual() u: Usuario,
    @Query('de') de?: string,
    @Query('ate') ate?: string,
    @Query('modo') modo?: string,
  ) {
    return this.metricas.calcular(await this.cardapio.restauranteDoDono(u.id, 'relatorios'), {
      de,
      ate,
      modo: (modo || undefined) as ModoFiltro | undefined,
    });
  }
}
