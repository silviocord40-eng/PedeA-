import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, Papeis } from '../auth/auth.guard.js';
import { AdminService } from './admin.service.js';

const SITUACOES = ['pendente', 'aprovado', 'recusado'];
const STATUS = ['aguardando_aprovacao', 'teste', 'ativa', 'carencia', 'bloqueada'];

/** Área da equipe do PedeAí. */
@Controller('admin')
@UseGuards(AutenticadoGuard)
@Papeis('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  /** Números gerenciais. Ex.: /admin/painel?uf=ES&cidade=Vila%20Velha&dias=30 */
  @Get('painel')
  painel(@Query('uf') uf?: string, @Query('cidade') cidade?: string, @Query('dias') dias?: string) {
    return this.admin.painel({ uf: lerUf(uf), cidade: cidade?.trim() || undefined, dias: dias ? Number(dias) : undefined });
  }

  /** Restaurantes com a assinatura. Filtros: situacao, status (da assinatura), uf, cidade. */
  @Get('restaurantes')
  restaurantes(
    @Query('situacao') situacao?: string,
    @Query('status') status?: string,
    @Query('uf') uf?: string,
    @Query('cidade') cidade?: string,
  ) {
    if (situacao && !SITUACOES.includes(situacao)) throw new BadRequestException('Situação deve ser pendente, aprovado ou recusado.');
    if (status && !STATUS.includes(status)) throw new BadRequestException('Situação da assinatura inválida.');
    return this.admin.listar({ situacao, status, uf: lerUf(uf), cidade: cidade?.trim() || undefined });
  }
}

function lerUf(uf?: string) {
  if (!uf) return undefined;
  if (!/^[A-Za-z]{2}$/.test(uf)) throw new BadRequestException('Estado (UF) inválido.');
  return uf.toUpperCase();
}
