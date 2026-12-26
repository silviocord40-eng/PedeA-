/** Horário de Brasília (UTC−3, sem horário de verão). */
const FUSO_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Horário em que o profissional não está disponível:
 * - pontual (`inicio` e `fim`): um período só, como uma consulta ou as férias;
 * - recorrente (`dia`, `de` e `ate`): toda semana no mesmo dia, como o almoço ou a folga. Se `ate` não vem depois de
 *   `de`, termina no dia seguinte: "22:00 a 02:00" passa da meia-noite, e "00:00 a 00:00" é o dia todo.
 */
export type PeriodoBloqueado =
  | { inicio: Date; fim: Date }
  | { /** 0 = domingo. */ dia: number; de: string; ate: string };

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Horário de bloqueio recorrente aceito: horas válidas, e iguais só no dia todo (00:00 a 00:00). */
export const horarioDeBloqueioValido = (de: string, ate: string) =>
  HORA.test(de) && HORA.test(ate) && (de !== ate || de === '00:00');

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));

/** Fim do bloqueio que vale no instante, ou null se nenhum vale. */
function fimEm(bloqueio: PeriodoBloqueado, instante: number): number | null {
  if ('inicio' in bloqueio) {
    const fim = bloqueio.fim.getTime();
    return bloqueio.inicio.getTime() <= instante && instante < fim ? fim : null;
  }
  const local = instante - FUSO_MS;
  const meiaNoite = local - (((local % DIA_MS) + DIA_MS) % DIA_MS);
  const duracao = (minutos(bloqueio.ate) - minutos(bloqueio.de) + 1440) % 1440 || 1440;
  // O bloqueio que vale agora pode ter começado hoje ou ontem, se passou da meia-noite.
  for (const inicioDoDia of [meiaNoite, meiaNoite - DIA_MS]) {
    if (new Date(inicioDoDia).getUTCDay() !== bloqueio.dia) continue;
    const inicio = inicioDoDia + minutos(bloqueio.de) * 60_000;
    const fim = inicio + duracao * 60_000;
    if (inicio <= local && local < fim) return fim + FUSO_MS;
  }
  return null;
}

/**
 * Até quando o profissional está bloqueado, ou null se está disponível agora. Bloqueios seguidos contam como um só
 * (folga no sábado e no domingo: volta na segunda), até uma semana à frente.
 */
export function bloqueadoAte(bloqueios: readonly PeriodoBloqueado[], agora = new Date()): Date | null {
  let ate: number | null = null;
  let instante = agora.getTime();
  const limite = instante + 7 * DIA_MS;
  for (;;) {
    const fins = bloqueios.map((b) => fimEm(b, instante)).filter((f): f is number => f !== null);
    if (!fins.length) break;
    ate = instante = Math.max(...fins);
    if (instante >= limite) break;
  }
  return ate === null ? null : new Date(ate);
}
