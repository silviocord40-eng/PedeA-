import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { booleanoOpcional, inteiroAnulavel, fotoAnulavel, textoAnulavel, textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { type Area, AREAS, type PeriodoBloqueado } from '@pedeai/shared';
import { type Cargo, CARGOS, type DadosFuncionario, FuncionariosService } from './funcionarios.service.js';

/** Cadastro da equipe do restaurante (garçons, cozinha, caixa...). */
@Controller('restaurantes/meu/funcionarios')
@UseGuards(AutenticadoGuard)
export class FuncionariosController {
  constructor(
    private readonly funcionarios: FuncionariosService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async listar(@UsuarioAtual() u: Usuario) {
    // Pedidos e mesas usam a lista para escolher o garçom.
    const lista = await this.funcionarios.listar(await this.cardapio.restauranteDoDono(u.id, 'pedidos', 'mesas'));
    // O salário e os bloqueios (com o motivo) de cada um são só do dono.
    if ((await this.cardapio.acesso(u.id))?.dono) return lista;
    return lista.map(({ salarioCentavos: _salario, bloqueios: _bloqueios, ...f }) => f);
  }

  /**
   * Ex.: { "nome": "Ana", "cargo": "garcom", "comissaoPercentual": 10, "salarioCentavos": 200000, "telefone": "27999990000" }.
   * Com uma função criada pelo dono: { "nome": "Rui", "cargo": "outro", "funcaoId": "…" }.
   */
  @Post()
  async criar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const restauranteId = await this.cardapio.restauranteDoDono(u.id);
    const dados: DadosFuncionario = {
      nome: textoObrigatorio(corpo, 'nome', 'o nome do funcionário'),
      telefone: textoAnulavel(corpo, 'telefone') ?? null,
      cargo: lerCargo(corpo) ?? semCargo(),
      cargoDescricao: textoAnulavel(corpo, 'cargoDescricao') ?? null,
      funcaoId: textoAnulavel(corpo, 'funcaoId') ?? null,
      funcaoDescricao: textoAnulavel(corpo, 'funcaoDescricao') ?? null,
      areas: lerAreas(corpo) ?? null,
      endereco: textoAnulavel(corpo, 'endereco') ?? null,
      comissaoPercentual: lerComissao(corpo) ?? null,
      salarioCentavos: inteiroAnulavel(corpo, 'salarioCentavos', 'O salário', 1) ?? null,
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl') ?? null,
      marcaMoto: textoAnulavel(corpo, 'marcaMoto') ?? null,
      modeloMoto: textoAnulavel(corpo, 'modeloMoto') ?? null,
    };
    // Todo profissional entra no painel com o celular e a senha: os dois são obrigatórios.
    const senha = textoOpcional(corpo, 'senha');
    if (!dados.telefone) throw new BadRequestException('Informe o celular do profissional para ele entrar no painel.');
    if (!senha) throw new BadRequestException('Crie uma senha para o profissional entrar no painel.');
    return this.funcionarios.criar(restauranteId, dados, senha);
  }

  @Patch(':id')
  async atualizar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const dados: Partial<DadosFuncionario> = {
      nome: textoOpcional(corpo, 'nome'),
      telefone: textoAnulavel(corpo, 'telefone'),
      cargo: lerCargo(corpo),
      cargoDescricao: textoAnulavel(corpo, 'cargoDescricao'),
      funcaoId: textoAnulavel(corpo, 'funcaoId'),
      funcaoDescricao: textoAnulavel(corpo, 'funcaoDescricao'),
      areas: lerAreas(corpo),
      endereco: textoAnulavel(corpo, 'endereco'),
      comissaoPercentual: lerComissao(corpo),
      salarioCentavos: inteiroAnulavel(corpo, 'salarioCentavos', 'O salário', 1),
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl'),
      habilitado: booleanoOpcional(corpo, 'habilitado'),
      marcaMoto: textoAnulavel(corpo, 'marcaMoto'),
      modeloMoto: textoAnulavel(corpo, 'modeloMoto'),
    };
    const mudancas = Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined));
    // Quem deixa de ser garçom perde a comissão.
    if (mudancas.cargo && mudancas.cargo !== 'garcom' && mudancas.comissaoPercentual === undefined) {
      mudancas.comissaoPercentual = null;
    }
    // "senha": texto cria ou troca a senha; ausente não muda. A senha é obrigatória, então não dá para apagá-la:
    // para bloquear alguém, desabilite o profissional.
    if ((corpo as Record<string, unknown> | null)?.senha === null) {
      throw new BadRequestException('A senha do painel é obrigatória. Para bloquear o profissional, desabilite-o.');
    }
    if ((corpo as Record<string, unknown> | null)?.telefone === null) {
      throw new BadRequestException('O celular do profissional é obrigatório para entrar no painel.');
    }
    const senha = textoOpcional(corpo, 'senha');
    return this.funcionarios.atualizar(await this.cardapio.restauranteDoDono(u.id), id, mudancas, senha);
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.funcionarios.remover(await this.cardapio.restauranteDoDono(u.id), id);
  }

  /**
   * Bloqueia horários do profissional (só o dono).
   * Pontual: { "inicio": "2026-12-26T14:00:00-03:00", "fim": "2026-12-26T16:00:00-03:00", "motivo": "Consulta" }.
   * Recorrente, toda semana: { "dias": [1, 3], "de": "12:00", "ate": "13:00" }; o dia todo é de 00:00 a 00:00.
   */
  @Post(':id/bloqueios')
  async bloquear(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const motivo = textoAnulavel(corpo, 'motivo')?.slice(0, 120) ?? null;
    const restauranteId = await this.cardapio.restauranteDoDono(u.id);
    return this.funcionarios.bloquear(restauranteId, id, lerPeriodos(corpo), motivo);
  }

  @Delete(':id/bloqueios/:bloqueioId')
  @HttpCode(204)
  async desbloquear(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Param('bloqueioId') bloqueioId: string) {
    await this.funcionarios.desbloquear(await this.cardapio.restauranteDoDono(u.id), id, bloqueioId);
  }
}

function semCargo(): never {
  throw new BadRequestException('Informe o cargo.');
}

function lerPeriodos(corpo: unknown): PeriodoBloqueado[] {
  const dias = (corpo as Record<string, unknown> | null | undefined)?.dias;
  if (dias === undefined) {
    const [inicio, fim] = ['inicio', 'fim'].map(
      (campo) => new Date(textoObrigatorio(corpo, campo, 'o começo e o fim do bloqueio')),
    );
    if (Number.isNaN(inicio!.getTime()) || Number.isNaN(fim!.getTime())) throw new BadRequestException('Data inválida.');
    return [{ inicio: inicio!, fim: fim! }];
  }
  if (!Array.isArray(dias) || !dias.length || dias.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
    throw new BadRequestException('Escolha pelo menos um dia da semana.');
  const de = textoObrigatorio(corpo, 'de', 'a hora do começo');
  const ate = textoObrigatorio(corpo, 'ate', 'a hora do fim');
  return [...new Set(dias as number[])].map((dia) => ({ dia, de, ate }));
}

function lerCargo(corpo: unknown): Cargo | undefined {
  const cargo = textoOpcional(corpo, 'cargo');
  if (cargo === undefined) return undefined;
  if (!(CARGOS as readonly string[]).includes(cargo)) throw new BadRequestException('Cargo inválido.');
  return cargo as Cargo;
}

/** Acessos ao painel só deste profissional: lista de áreas; null volta para os da função. */
function lerAreas(corpo: unknown): Area[] | null | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.areas;
  if (valor === undefined || valor === null) return valor;
  if (!Array.isArray(valor) || valor.some((a) => !(AREAS as readonly unknown[]).includes(a))) {
    throw new BadRequestException('Acessos inválidos.');
  }
  return valor as Area[];
}

/** Comissão em %, número com até 2 casas (ex.: 10 ou 2.5). null apaga. */
function lerComissao(corpo: unknown): number | null | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.comissaoPercentual;
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (
    typeof valor !== 'number' ||
    !Number.isFinite(valor) ||
    Math.round(valor * 100) !== Math.round(valor * 1e6) / 1e4
  ) {
    throw new BadRequestException('A comissão deve ser um número, ex.: 10 ou 2,5.');
  }
  return valor;
}
