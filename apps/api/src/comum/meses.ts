/** Brasília (UTC−3, sem horário de verão). */
const FUSO_MS = 3 * 60 * 60 * 1000;

/** Mês de agora em Brasília (AAAA-MM). */
export function mesAtual(agora = new Date()): string {
  return new Date(agora.getTime() - FUSO_MS).toISOString().slice(0, 7);
}

/** "2026-01" → "2025-12". */
export function mesAnterior(mes: string): string {
  const [ano, m] = mes.split('-').map(Number) as [number, number];
  return m === 1 ? `${ano - 1}-12` : `${ano}-${String(m - 1).padStart(2, '0')}`;
}
