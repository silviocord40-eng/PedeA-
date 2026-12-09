import { join } from 'node:path';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const DB = Symbol('DB');

const PASTA_MIGRACOES = join(import.meta.dirname, '..', '..', 'drizzle');

export interface ConexaoDb {
  db: Db;
  fechar: () => Promise<void>;
}

/**
 * Abre o banco. Com "pglite:" usa o PostgreSQL embutido (bom para desenvolvimento e testes)
 * ; com "postgres://" conecta num PostgreSQL de verdade. Nos dois casos aplica as migrações ao subir.
 */
export async function conectar(url: string): Promise<ConexaoDb> {
  if (url.startsWith('pglite:')) {
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle } = await import('drizzle-orm/pglite');
    const { migrate } = await import('drizzle-orm/pglite/migrator');
    const destino = url.slice('pglite:'.length);
    const cliente = destino === 'memoria' ? new PGlite() : new PGlite(destino);
    const db = drizzle(cliente, { schema });
    await migrate(db, { migrationsFolder: PASTA_MIGRACOES });
    return { db: db as unknown as Db, fechar: () => cliente.close() };
  }

  const { Pool } = await import('pg');
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const { migrate } = await import('drizzle-orm/node-postgres/migrator');
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema });
  // Aplica as migrações pendentes ao subir (o drizzle registra as já aplicadas e não repete).
  await migrate(db, { migrationsFolder: PASTA_MIGRACOES });
  return { db: db as unknown as Db, fechar: () => pool.end() };
}
