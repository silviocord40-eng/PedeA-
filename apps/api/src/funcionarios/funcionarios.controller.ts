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
import { booleanoOpcional, fotoAnulavel, textoAnulavel, textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { type Area, AREAS } from '@pedeai/shared';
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
    return this.funcionarios.listar(await this.cardapio.restauranteDoDono(u.id, 'pedidos', 'mesas'));
  }

  /**
   * Ex.: { "nome": "Ana", "cargo": "garcom", "comissaoPercentual": 10, "telefone": "27999990000" }.
   * Com uma função criada pelo dono: { "nome": "Rui", "cargo": "outro", "funcaoId": "…" }.
   */
  @Post()
  async criar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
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
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl') ?? null,
      marcaMoto: textoAnulavel(corpo, 'marcaMoto') ?? null,
      modeloMoto: textoAnulavel(corpo, 'modeloMoto') ?? null,
    };
    return this.funcionarios.criar(await this.cardapio.restauranteDoDono(u.id), dados, textoOpcional(corpo, 'senha'));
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
    // "senha": texto cria ou troca a senha; null tira o acesso ao painel; ausente não muda.
    const senha = (corpo as Record<string, unknown> | null)?.senha === null ? null : textoOpcional(corpo, 'senha');
    return this.funcionarios.atualizar(await this.cardapio.restauranteDoDono(u.id), id, mudancas, senha);
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.funcionarios.remover(await this.cardapio.restauranteDoDono(u.id), id);
  }
}

function semCargo(): never {
  throw new BadRequestException('Informe o cargo.');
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
