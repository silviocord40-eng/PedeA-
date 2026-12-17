import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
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

/** Avaliações dos clientes, com os mesmos filtros. Ex.: /restaurantes/meu/avaliacoes?de=2026-12-01&ate=2026-12-31 */
@Controller('restaurantes/meu/avaliacoes')
@UseGuards(AutenticadoGuard)
export class AvaliacoesController {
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
    return this.metricas.avaliacoes(await this.cardapio.restauranteDoDono(u.id, 'relatorios'), {
      de,
      ate,
      modo: (modo || undefined) as ModoFiltro | undefined,
    });
  }
}

/** Para o garçom: as comissões dele no período. Ex.: /restaurantes/meu/minhas-comissoes?de=2026-12-01&ate=2026-12-31 */
@Controller('restaurantes/meu/minhas-comissoes')
@UseGuards(AutenticadoGuard)
export class MinhasComissoesController {
  constructor(
    private readonly metricas: MetricasService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async ver(@UsuarioAtual() u: Usuario, @Query('de') de?: string, @Query('ate') ate?: string) {
    const acesso = await this.cardapio.acesso(u.id);
    if (!acesso || !acesso.funcionarioId || acesso.cargo !== 'garcom') {
      throw new ForbiddenException('Só o garçom vê as próprias comissões. O dono vê todas em Relatórios financeiros.');
    }
    return this.metricas.comissoesDoGarcom(acesso.restauranteId, acesso.funcionarioId, { de, ate });
  }
}
