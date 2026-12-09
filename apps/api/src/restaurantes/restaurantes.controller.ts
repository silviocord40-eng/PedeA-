import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, Papeis, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { textoObrigatorio } from '../comum/validar.js';
import { RestaurantesService } from './restaurantes.service.js';

@Controller('restaurantes')
@UseGuards(AutenticadoGuard)
export class RestaurantesController {
  constructor(private readonly restaurantes: RestaurantesService) {}

  @Post()
  cadastrar(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    return this.restaurantes.cadastrar(usuario, {
      nome: textoObrigatorio(corpo, 'nome', 'o nome do restaurante'),
      cnpj: textoObrigatorio(corpo, 'cnpj', 'o CNPJ'),
      telefone: textoObrigatorio(corpo, 'telefone', 'o celular do restaurante'),
      endereco: textoObrigatorio(corpo, 'endereco', 'o endereço do restaurante'),
    });
  }

  @Get('meu')
  meu(@UsuarioAtual() usuario: Usuario) {
    return this.restaurantes.doDono(usuario.id);
  }
}

const SITUACOES = ['pendente', 'aprovado', 'recusado'] as const;

@Controller('admin/restaurantes')
@UseGuards(AutenticadoGuard)
@Papeis('admin')
export class AdminRestaurantesController {
  constructor(private readonly restaurantes: RestaurantesService) {}

  @Get()
  listar(@Query('situacao') situacao?: string) {
    if (situacao && !SITUACOES.includes(situacao as (typeof SITUACOES)[number])) {
      throw new BadRequestException('Situação deve ser pendente, aprovado ou recusado.');
    }
    return this.restaurantes.listar(situacao as (typeof SITUACOES)[number] | undefined);
  }

  @Post(':id/aprovar')
  @HttpCode(200)
  aprovar(@Param('id') id: string) {
    return this.restaurantes.aprovar(id);
  }

  @Post(':id/recusar')
  @HttpCode(200)
  recusar(@Param('id') id: string) {
    return this.restaurantes.recusar(id);
  }
}
