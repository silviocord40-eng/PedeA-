import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import { and, asc, eq } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { entregadores } from '../db/schema.js';
import { entregadoresBloqueados, horarioDeBrasilia } from '../funcionarios/bloqueios.js';

export interface DadosEntregador {
  nome: string;
  telefone: string;
  marcaMoto: string;
  modeloMoto: string;
  fotoUrl?: string | null;
}

type Entregador = typeof entregadores.$inferSelect;

/** Entregadores são da equipe de cada restaurante. */
@Injectable()
export class EntregadoresService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string) {
    const bloqueados = await entregadoresBloqueados(this.db, restauranteId);
    return this.db
      .select()
      .from(entregadores)
      .where(and(eq(entregadores.restauranteId, restauranteId), eq(entregadores.ativo, true)))
      .orderBy(asc(entregadores.nome))
      .then((lista) => lista.map((e) => ({ ...publicar(e), bloqueadoAte: bloqueados.get(e.id) ?? null })));
  }

  async criar(restauranteId: string, dados: DadosEntregador) {
    const telefone = telefoneValido(dados.telefone);
    await this.semTelefoneRepetido(restauranteId, telefone);
    const [existente] = await this.db
      .select()
      .from(entregadores)
      .where(and(eq(entregadores.restauranteId, restauranteId), eq(entregadores.telefone, telefone)))
      .limit(1);
    if (existente) {
      // Reativa quem já trabalhou na loja e foi removido.
      const [e] = await this.db
        .update(entregadores)
        .set({ ...dados, telefone, ativo: true })
        .where(eq(entregadores.id, existente.id))
        .returning();
      return publicar(e!);
    }
    const [e] = await this.db
      .insert(entregadores)
      .values({ restauranteId, ...dados, telefone })
      .returning();
    return publicar(e!);
  }

  async atualizar(restauranteId: string, id: string, dados: Partial<DadosEntregador>) {
    const atual = await this.doRestaurante(restauranteId, id);
    const mudancas: Partial<DadosEntregador> = { ...dados };
    if (dados.telefone !== undefined) {
      mudancas.telefone = telefoneValido(dados.telefone);
      if (mudancas.telefone !== atual.telefone) await this.semTelefoneRepetido(restauranteId, mudancas.telefone);
    }
    const [e] = await this.db.update(entregadores).set(mudancas).where(eq(entregadores.id, id)).returning();
    return publicar(e!);
  }

  async remover(restauranteId: string, id: string) {
    await this.doRestaurante(restauranteId, id);
    // Mantém o registro para o histórico dos pedidos já entregues.
    await this.db.update(entregadores).set({ ativo: false }).where(eq(entregadores.id, id));
  }

  /** Entregador ativo do restaurante; usado ao despachar um pedido. */
  async doRestaurante(restauranteId: string, id: string): Promise<Entregador> {
    if (!idValido(id)) throw new NotFoundException('Entregador não encontrado.');
    const [e] = await this.db
      .select()
      .from(entregadores)
      .where(and(eq(entregadores.id, id), eq(entregadores.restauranteId, restauranteId), eq(entregadores.ativo, true)))
      .limit(1);
    if (!e) throw new NotFoundException('Entregador não encontrado.');
    return e;
  }

  /** Entregador que pode levar um pedido agora: fora dos horários bloqueados. */
  async disponivel(restauranteId: string, id: string): Promise<Entregador> {
    const e = await this.doRestaurante(restauranteId, id);
    const ate = (await entregadoresBloqueados(this.db, restauranteId)).get(e.id);
    if (ate) throw new ConflictException(`${e.nome} está com o horário bloqueado até ${horarioDeBrasilia(ate)}.`);
    return e;
  }

  private async semTelefoneRepetido(restauranteId: string, telefone: string) {
    const [e] = await this.db
      .select({ id: entregadores.id })
      .from(entregadores)
      .where(
        and(
          eq(entregadores.restauranteId, restauranteId),
          eq(entregadores.telefone, telefone),
          eq(entregadores.ativo, true),
        ),
      )
      .limit(1);
    if (e) throw new ConflictException('Já existe um entregador com este telefone.');
  }
}

function telefoneValido(entrada: string): string {
  const t = normalizarTelefone(entrada);
  if (!t) throw new BadRequestException('Telefone inválido. Use o celular com DDD, ex.: (27) 99999-0000.');
  return t;
}

export function publicar(e: Entregador) {
  return {
    id: e.id,
    nome: e.nome,
    telefone: e.telefone,
    marcaMoto: e.marcaMoto,
    modeloMoto: e.modeloMoto,
    fotoUrl: e.fotoUrl,
  };
}
