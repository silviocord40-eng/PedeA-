import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { ClientesService } from './clientes.service.js';

/** Lista de clientes do restaurante e o total. Ex.: /restaurantes/meu/clientes?busca=maria */
@Controller('restaurantes/meu/clientes')
@UseGuards(AutenticadoGuard)
export class ClientesController {
  constructor(
    private readonly clientes: ClientesService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async listar(@UsuarioAtual() u: Usuario, @Query('busca') busca?: string) {
    return this.clientes.listar(await this.cardapio.restauranteDoDono(u.id, 'clientes'), busca?.slice(0, 80));
  }
}
