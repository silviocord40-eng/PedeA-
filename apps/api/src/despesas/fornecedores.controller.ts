import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { textoAnulavel, textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { type DadosFornecedor, FornecedoresService } from './fornecedores.service.js';

/** Ex.: { "nome": "Distribuidora Sol", "cnpj": "11.222.333/0001-81", "telefone": "2733334444" }. */
@Controller('restaurantes/meu/fornecedores')
@UseGuards(AutenticadoGuard)
export class FornecedoresController {
  constructor(
    private readonly fornecedores: FornecedoresService,
    private readonly cardapio: CardapioService,
  ) {}

  private loja(u: Usuario) {
    // Quem lança despesas (acesso aos relatórios) também cuida dos fornecedores.
    return this.cardapio.restauranteDoDono(u.id, 'relatorios');
  }

  @Get()
  async listar(@UsuarioAtual() u: Usuario) {
    return this.fornecedores.listar(await this.loja(u));
  }

  @Post()
  async criar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.fornecedores.criar(await this.loja(u), {
      nome: textoObrigatorio(corpo, 'nome', 'o nome do fornecedor'),
      cnpj: textoObrigatorio(corpo, 'cnpj', 'o CNPJ'),
      telefone: textoAnulavel(corpo, 'telefone') ?? null,
    });
  }

  @Patch(':id')
  async editar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const dados = {
      nome: textoOpcional(corpo, 'nome'),
      cnpj: textoOpcional(corpo, 'cnpj'),
      telefone: textoAnulavel(corpo, 'telefone'),
    };
    const mudancas = Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined));
    return this.fornecedores.editar(await this.loja(u), id, mudancas as Partial<DadosFornecedor>);
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.fornecedores.remover(await this.loja(u), id);
  }
}
