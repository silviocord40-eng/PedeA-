/** Dias em AAAA-MM-DD, sempre no horário de Brasília (UTC−3), como a API separa os pedidos. */
const FUSO_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

const comoData = (dia: string) => new Date(`${dia}T00:00:00Z`);

export const diaDe = (instante: string | number) =>
  new Date(new Date(instante).getTime() - FUSO_MS).toISOString().slice(0, 10);

export const somarDias = (dia: string, n: number) =>
  new Date(comoData(dia).getTime() + n * DIA_MS).toISOString().slice(0, 10);

/** "2026-12" e 1 → "2027-01". */
export function somarMeses(mes: string, n: number): string {
  const [ano, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(ano, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** "2026-12-26" → "26/12". */
export const diaCurto = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;

/** "2026-12-26" → "sábado, 26/12"; com o ano quando não é o de `hoje`. */
export function diaPorExtenso(dia: string, hoje: string): string {
  const semana = comoData(dia).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });
  return `${semana}, ${diaCurto(dia)}${dia.slice(0, 4) === hoje.slice(0, 4) ? '' : `/${dia.slice(0, 4)}`}`;
}

/** "2026-12" → "dezembro de 2026". */
export const mesPorExtenso = (mes: string) =>
  comoData(`${mes}-01`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Semanas do mês, de domingo a sábado; null onde o dia é de outro mês. */
export function semanasDoMes(mes: string): (string | null)[][] {
  const primeiro = `${mes}-01`;
  const quantos = comoData(somarDias(`${somarMeses(mes, 1)}-01`, -1)).getUTCDate();
  const casas: (string | null)[] = [
    ...Array<null>(comoData(primeiro).getUTCDay()).fill(null),
    ...Array.from({ length: quantos }, (_, i) => somarDias(primeiro, i)),
  ];
  while (casas.length % 7) casas.push(null);
  return Array.from({ length: casas.length / 7 }, (_, i) => casas.slice(i * 7, i * 7 + 7));
}
