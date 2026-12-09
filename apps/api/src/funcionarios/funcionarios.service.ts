import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import { and, asc, eq } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { funcionarios } from '../db/schema.js';

export const CARGOS = ['garcom', 'atendente', 'caixa', 'cozinheiro', 'auxiliar_cozinha', 'gerente', 'outro'] as const;
export type Cargo = (typeof CARGOS)[number];

/** Comissão máxima aceita para garçom (a taxa de serviço costuma ser 10%). */
const COMISSAO_MAXIMA = 30;

export interface DadosFuncionario {
  nome: string;
  telefone: string | null;
  cargo: Cargo;
  cargoDescricao: string | null;
  /** Descrição da função, em texto livre. */
  funcaoDescricao: string | null;
  endereco: string | null;
  /** Em %, ex.: 10 ou 2,5. Só vale para garçom. */
  comissaoPercentual: number | null;
  fotoUrl: string | null;
}

type Funcionario = typeof funcionarios.$inferSelect;

/** Equipe do restaurante: cargos e comissão dos garçons. */
@Injectable()
export class FuncionariosService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string) {
    const lista = await this.db
      .select()
      .from(funcionarios)
      .where(and(eq(funcionarios.restauranteId, restauranteId), eq(funcionarios.ativo, true)))
      .orderBy(asc(funcionarios.nome));
    return lista.map(publicarFuncionario);
  }

  async criar(restauranteId: string, dados: DadosFuncionario) {
    const [f] = await this.db
      .insert(funcionarios)
      .values({ restauranteId, ...paraBanco(dados) })
      .returning();
    return publicarFuncionario(f!);
  }

  async atualizar(restauranteId: string, id: string, mudancas: Partial<DadosFuncionario>) {
    const atual = publicarFuncionario(await this.doRestaurante(restauranteId, id));
    const dados = { ...atual, ...mudancas } as DadosFuncionario;
    const [f] = await this.db.update(funcionarios).set(paraBanco(dados)).where(eq(funcionarios.id, id)).returning();
    return publicarFuncionario(f!);
  }

  async remover(restauranteId: string, id: string) {
    await this.doRestaurante(restauranteId, id);
    // Mantém o registro para o histórico de comissões.
    await this.db.update(funcionarios).set({ ativo: false }).where(eq(funcionarios.id, id));
  }

  async doRestaurante(restauranteId: string, id: string): Promise<Funcionario> {
    if (!idValido(id)) throw new NotFoundException('Funcionário não encontrado.');
    const [f] = await this.db
      .select()
      .from(funcionarios)
      .where(and(eq(funcionarios.id, id), eq(funcionarios.restauranteId, restauranteId), eq(funcionarios.ativo, true)))
      .limit(1);
    if (!f) throw new NotFoundException('Funcionário não encontrado.');
    return f;
  }

  /** Garçom ativo do restaurante; usado nas mesas e nos pedidos. */
  async garcom(restauranteId: string, id: string): Promise<Funcionario> {
    const f = await this.doRestaurante(restauranteId, id);
    if (f.cargo !== 'garcom') throw new BadRequestException(`${f.nome} não está cadastrado como garçom.`);
    return f;
  }
}

function paraBanco(d: DadosFuncionario) {
  if (!CARGOS.includes(d.cargo)) throw new BadRequestException('Cargo inválido.');
  let telefone: string | null = null;
  if (d.telefone) {
    telefone = normalizarTelefone(d.telefone);
    if (!telefone) throw new BadRequestException('Telefone inválido. Use o celular com DDD, ex.: (27) 99999-0000.');
  }
  if (d.cargo === 'outro' && !d.cargoDescricao?.trim()) throw new BadRequestException('Informe o nome do cargo.');
  const garcom = d.cargo === 'garcom';
  if (d.comissaoPercentual !== null && d.comissaoPercentual !== undefined) {
    if (!garcom) throw new BadRequestException('Só o cargo de garçom tem comissão.');
    if (d.comissaoPercentual < 0 || d.comissaoPercentual > COMISSAO_MAXIMA) {
      throw new BadRequestException(`A comissão deve ficar entre 0% e ${COMISSAO_MAXIMA}%.`);
    }
  }
  return {
    nome: d.nome,
    telefone,
    cargo: d.cargo,
    cargoDescricao: d.cargo === 'outro' ? d.cargoDescricao!.trim() : null,
    funcaoDescricao: d.funcaoDescricao?.trim() || null,
    endereco: d.endereco?.trim() || null,
    comissaoPontosBase: garcom && d.comissaoPercentual ? Math.round(d.comissaoPercentual * 100) : null,
    fotoUrl: d.fotoUrl,
  };
}

export function publicarFuncionario(f: Funcionario) {
  return {
    id: f.id,
    nome: f.nome,
    telefone: f.telefone,
    cargo: f.cargo as Cargo,
    cargoDescricao: f.cargoDescricao,
    funcaoDescricao: f.funcaoDescricao,
    endereco: f.endereco,
    comissaoPercentual: f.comissaoPontosBase === null ? null : f.comissaoPontosBase / 100,
    fotoUrl: f.fotoUrl,
  };
}
