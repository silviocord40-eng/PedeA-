import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { textoObrigatorio, textoOpcional, fotoAnulavel } from '../comum/validar.js';
import { type DadosEntregador, EntregadoresService } from './entregadores.service.js';

/** Cadastro dos entregadores da equipe do restaurante. */
@Controller('restaurantes/meu/entregadores')
@UseGuards(AutenticadoGuard)
export class EntregadoresController {
  constructor(
    private readonly entregadores: EntregadoresService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async listar(@UsuarioAtual() u: Usuario) {
    return this.entregadores.listar(await this.cardapio.restauranteDoDono(u.id, 'entregadores', 'pedidos'));
  }

  /** Ex.: { "nome": "João", "telefone": "27999990000", "marcaMoto": "Honda", "modeloMoto": "CG 160" }. */
  @Post()
  async criar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const dados: DadosEntregador = {
      nome: textoObrigatorio(corpo, 'nome', 'o nome do entregador'),
      telefone: textoObrigatorio(corpo, 'telefone', 'o telefone do entregador'),
      marcaMoto: textoObrigatorio(corpo, 'marcaMoto', 'a marca da moto'),
      modeloMoto: textoObrigatorio(corpo, 'modeloMoto', 'o modelo da moto'),
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl') ?? null,
    };
    return this.entregadores.criar(await this.cardapio.restauranteDoDono(u.id, 'entregadores'), dados);
  }

  @Patch(':id')
  async atualizar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const dados: Partial<DadosEntregador> = {};
    for (const campo of ['nome', 'telefone', 'marcaMoto', 'modeloMoto'] as const) {
      const valor = textoOpcional(corpo, campo);
      if (valor !== undefined) dados[campo] = valor;
    }
    const foto = fotoAnulavel(corpo, 'fotoUrl');
    if (foto !== undefined) dados.fotoUrl = foto;
    return this.entregadores.atualizar(await this.cardapio.restauranteDoDono(u.id, 'entregadores'), id, dados);
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.entregadores.remover(await this.cardapio.restauranteDoDono(u.id, 'entregadores'), id);
  }
}
