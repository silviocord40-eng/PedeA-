import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { mesAtual } from '../comum/meses.js';
import { inteiroOpcional, textoAnulavel, textoOpcional } from '../comum/validar.js';
import { type CategoriaDespesa, type DadosDespesa, DespesasService } from './despesas.service.js';

/**
 * Despesas do restaurante. Ex.: { "descricao": "Aluguel", "categoria": "aluguel", "valorCentavos": 350000,
 * "tipo": "fixa", "data": "2026-12" }. Quem acessa os relatórios financeiros também lança as despesas.
 */
@Controller('restaurantes/meu/despesas')
@UseGuards(AutenticadoGuard)
export class DespesasController {
  constructor(
    private readonly despesas: DespesasService,
    private readonly cardapio: CardapioService,
  ) {}

  private loja(u: Usuario) {
    return this.cardapio.restauranteDoDono(u.id, 'relatorios');
  }

  /** Despesas de um mês (AAAA-MM; padrão: mês atual). */
  @Get()
  async listar(@UsuarioAtual() u: Usuario, @Query('mes') mes?: string) {
    const loja = await this.loja(u);
    const dono = !!(await this.cardapio.acesso(u.id))?.dono;
    return this.despesas.doMes(loja, mes || mesAtual(), dono);
  }

  @Post()
  async criar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.despesas.criar(await this.loja(u), ler(corpo) as DadosDespesa);
  }

  @Patch(':id')
  async editar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.despesas.editar(await this.loja(u), id, ler(corpo));
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.despesas.remover(await this.loja(u), id);
  }
}

function ler(corpo: unknown): Partial<DadosDespesa> {
  const dados = {
    descricao: textoOpcional(corpo, 'descricao'),
    categoria: textoOpcional(corpo, 'categoria') as CategoriaDespesa | undefined,
    valorCentavos: inteiroOpcional(corpo, 'valorCentavos', 'O valor', 1),
    tipo: textoOpcional(corpo, 'tipo') as 'fixa' | 'avulsa' | undefined,
    data: textoOpcional(corpo, 'data'),
    fimMes: textoAnulavel(corpo, 'fimMes'),
    fornecedorId: textoAnulavel(corpo, 'fornecedorId'),
    numeroNf: textoAnulavel(corpo, 'numeroNf'),
  };
  return Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined));
}
