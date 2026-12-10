import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { formatarCnpj, normalizarCnpj } from '@pedeai/shared';
import { and, asc, eq, ne } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { fornecedores } from '../db/schema.js';

export interface DadosFornecedor {
  nome: string;
  cnpj: string;
  telefone: string | null;
}

type Fornecedor = typeof fornecedores.$inferSelect;

/** Fornecedores do restaurante, para ligar às despesas com nota fiscal. */
@Injectable()
export class FornecedoresService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string) {
    const lista = await this.db
      .select()
      .from(fornecedores)
      .where(and(eq(fornecedores.restauranteId, restauranteId), eq(fornecedores.ativo, true)))
      .orderBy(asc(fornecedores.nome));
    return lista.map(publicarFornecedor);
  }

  async criar(restauranteId: string, dados: DadosFornecedor) {
    const valores = paraBanco(dados);
    await this.cnpjLivre(restauranteId, valores.cnpj);
    const [f] = await this.db
      .insert(fornecedores)
      .values({ restauranteId, ...valores })
      .returning();
    return publicarFornecedor(f!);
  }

  async editar(restauranteId: string, id: string, mudancas: Partial<DadosFornecedor>) {
    const atual = await this.doRestaurante(restauranteId, id);
    const valores = paraBanco({ ...publicarFornecedor(atual), cnpj: atual.cnpj, ...mudancas });
    await this.cnpjLivre(restauranteId, valores.cnpj, id);
    const [f] = await this.db.update(fornecedores).set(valores).where(eq(fornecedores.id, id)).returning();
    return publicarFornecedor(f!);
  }

  /** Some da lista, mas continua nas despesas já lançadas. */
  async remover(restauranteId: string, id: string) {
    await this.doRestaurante(restauranteId, id);
    await this.db.update(fornecedores).set({ ativo: false }).where(eq(fornecedores.id, id));
  }

  async doRestaurante(restauranteId: string, id: string): Promise<Fornecedor> {
    if (!idValido(id)) throw new NotFoundException('Fornecedor não encontrado.');
    const [f] = await this.db
      .select()
      .from(fornecedores)
      .where(and(eq(fornecedores.id, id), eq(fornecedores.restauranteId, restauranteId), eq(fornecedores.ativo, true)))
      .limit(1);
    if (!f) throw new NotFoundException('Fornecedor não encontrado.');
    return f;
  }

  private async cnpjLivre(restauranteId: string, cnpj: string, exceto?: string) {
    const [outro] = await this.db
      .select({ nome: fornecedores.nome })
      .from(fornecedores)
      .where(
        and(
          eq(fornecedores.restauranteId, restauranteId),
          eq(fornecedores.cnpj, cnpj),
          eq(fornecedores.ativo, true),
          ...(exceto ? [ne(fornecedores.id, exceto)] : []),
        ),
      )
      .limit(1);
    if (outro) throw new ConflictException(`Este CNPJ já está cadastrado (${outro.nome}).`);
  }
}

function paraBanco(d: DadosFornecedor) {
  const nome = d.nome?.trim();
  if (!nome) throw new BadRequestException('Informe o nome do fornecedor.');
  if (nome.length > 120) throw new BadRequestException('Nome muito longo.');
  const cnpj = normalizarCnpj(d.cnpj ?? '');
  if (!cnpj) throw new BadRequestException('CNPJ inválido. Confira os 14 números.');
  let telefone: string | null = null;
  if (d.telefone) {
    const digitos = d.telefone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    if (digitos.length !== 10 && digitos.length !== 11) {
      throw new BadRequestException('Telefone inválido. Use o número com DDD, ex.: (27) 3333-4444.');
    }
    telefone = `+55${digitos}`;
  }
  return { nome, cnpj, telefone };
}

export function publicarFornecedor(f: Fornecedor) {
  return { id: f.id, nome: f.nome, cnpj: formatarCnpj(f.cnpj), telefone: f.telefone };
}
