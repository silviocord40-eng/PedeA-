/**
 * Regras da assinatura do restaurante no PedeAí.
 *
 * - Plano único de R$ 89,00 por mês.
 * - 30 dias de teste grátis a partir do cadastro, sem cartão.
 * - Ao fim do teste, a loja só continua vendendo se assinar.
 * - Se uma mensalidade não for paga, a loja tem 3 dias de carência
 *   antes do bloqueio.
 */

export const PRECO_PLANO_CENTAVOS = 8_900;
export const DIAS_TESTE_GRATIS = 30;
export const DIAS_CARENCIA = 3;

const DIA_MS = 24 * 60 * 60 * 1000;

export type StatusAssinatura = 'teste' | 'ativa' | 'carencia' | 'bloqueada';

export interface SituacaoAssinatura {
  /** Quando o restaurante começou o teste grátis (data do cadastro aprovado). */
  testeIniciadoEm: Date;
  /** Até quando a última mensalidade paga cobre. Nulo se nunca assinou. */
  pagoAte: Date | null;
}

export function fimDoTeste(testeIniciadoEm: Date): Date {
  return new Date(testeIniciadoEm.getTime() + DIAS_TESTE_GRATIS * DIA_MS);
}

export function statusAssinatura(situacao: SituacaoAssinatura, agora: Date): StatusAssinatura {
  const t = agora.getTime();
  if (t < fimDoTeste(situacao.testeIniciadoEm).getTime()) return 'teste';

  const { pagoAte } = situacao;
  if (!pagoAte) return 'bloqueada';
  if (t <= pagoAte.getTime()) return 'ativa';
  if (t <= pagoAte.getTime() + DIAS_CARENCIA * DIA_MS) return 'carencia';
  return 'bloqueada';
}

/** A loja aparece para os clientes e recebe pedidos? */
export function lojaPodeVender(situacao: SituacaoAssinatura, agora: Date): boolean {
  return statusAssinatura(situacao, agora) !== 'bloqueada';
}

/** Dias inteiros que faltam para o teste acabar (0 se já acabou). */
export function diasRestantesDeTeste(testeIniciadoEm: Date, agora: Date): number {
  const restante = fimDoTeste(testeIniciadoEm).getTime() - agora.getTime();
  return restante <= 0 ? 0 : Math.ceil(restante / DIA_MS);
}

export function formatarPreco(centavos: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);
}
