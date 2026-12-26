import { bloqueadoAte, type PeriodoBloqueado } from '@pedeai/shared';
import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/db.js';
import { bloqueiosProfissional, funcionarios } from '../db/schema.js';

export type Bloqueio = typeof bloqueiosProfissional.$inferSelect;

/** A tabela garante que cada bloqueio é pontual (início e fim) ou recorrente (dia, de e até). */
export const periodoDoBloqueio = (b: Bloqueio): PeriodoBloqueado =>
  b.inicio && b.fim ? { inicio: b.inicio, fim: b.fim } : { dia: b.dia!, de: b.de!, ate: b.ate! };

/** Dos profissionais indicados, os que estão bloqueados agora e até quando. */
export async function profissionaisBloqueados(db: Db, ids: string[], agora = new Date()): Promise<Map<string, Date>> {
  if (!ids.length) return new Map();
  const lista = await db.select().from(bloqueiosProfissional).where(inArray(bloqueiosProfissional.funcionarioId, ids));
  const bloqueados = new Map<string, Date>();
  for (const id of new Set(lista.map((b) => b.funcionarioId))) {
    const dele = lista.filter((b) => b.funcionarioId === id);
    const ate = bloqueadoAte(dele.map(periodoDoBloqueio), agora);
    if (ate) bloqueados.set(id, ate);
  }
  return bloqueados;
}

/** Entregadores do restaurante bloqueados agora (pelo id de entregador) e até quando. */
export async function entregadoresBloqueados(db: Db, restauranteId: string): Promise<Map<string, Date>> {
  const equipe = await db
    .select({ id: funcionarios.id, entregadorId: funcionarios.entregadorId })
    .from(funcionarios)
    .where(eq(funcionarios.restauranteId, restauranteId));
  const ligados = equipe.filter((f) => f.entregadorId);
  const bloqueados = await profissionaisBloqueados(
    db,
    ligados.map((f) => f.id),
  );
  return new Map(ligados.filter((f) => bloqueados.has(f.id)).map((f) => [f.entregadorId!, bloqueados.get(f.id)!]));
}

const formato = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** "26/12, 14:00", no horário de Brasília. */
export const horarioDeBrasilia = (instante: Date) => formato.format(instante);
