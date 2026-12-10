import type { FormaPagamento } from './pedido.js';

/**
 * Comanda: cada pedido que chega ao restaurante ganha uma, numerada por dia (1, 2, 3...).
 * O caixa fecha a comanda quando recebe o pagamento (ou confere o que já foi pago pelo app).
 */
export type SituacaoComanda = 'aberta' | 'fechada' | 'cancelada';

/** Como o caixa recebeu. "app": já pago pelo app (Pix ou crédito online), o caixa só confere. */
export type FormaRecebimento = 'dinheiro' | 'debito' | 'credito' | 'pix' | 'app';
export const FORMAS_RECEBIMENTO: readonly FormaRecebimento[] = ['dinheiro', 'debito', 'credito', 'pix', 'app'];

export const ROTULO_FORMA_RECEBIMENTO: Record<FormaRecebimento, string> = {
  dinheiro: 'Dinheiro',
  debito: 'Débito',
  credito: 'Crédito',
  pix: 'Pix',
  app: 'Pago pelo app',
};

/** Forma que o caixa encontra já marcada, conforme o que o cliente escolheu ao pedir. */
export function formaSugerida(forma: FormaPagamento | null | undefined): FormaRecebimento | null {
  switch (forma) {
    case 'pix':
    case 'cartao':
      return 'app';
    case 'pix_entrega':
      return 'pix';
    case 'credito_entrega':
      return 'credito';
    case 'debito':
      return 'debito';
    case 'dinheiro':
      return 'dinheiro';
    default:
      return null; // mesa: o cliente escolhe na hora de pagar
  }
}

export class RecebimentoInvalidoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'RecebimentoInvalidoError';
  }
}

/**
 * Confere o fechamento e calcula o troco. Em dinheiro, o valor recebido é opcional
 * (sem ele, conta como o valor exato); nas outras formas, não há troco.
 */
export function calcularTroco(
  valorCentavos: number,
  forma: FormaRecebimento,
  recebidoCentavos?: number | null,
): { recebidoCentavos: number; trocoCentavos: number } {
  if (forma !== 'dinheiro') {
    if (recebidoCentavos != null && recebidoCentavos !== valorCentavos) {
      throw new RecebimentoInvalidoError('Valor recebido diferente do total só vale para dinheiro.');
    }
    return { recebidoCentavos: valorCentavos, trocoCentavos: 0 };
  }
  const recebido = recebidoCentavos ?? valorCentavos;
  if (!Number.isInteger(recebido) || recebido < valorCentavos) {
    throw new RecebimentoInvalidoError('O valor recebido é menor que o total da comanda.');
  }
  return { recebidoCentavos: recebido, trocoCentavos: recebido - valorCentavos };
}

/** Dia local (AAAA-MM-DD) em Vila Velha, UTC−3 o ano todo: a numeração das comandas recomeça a cada dia. */
export function diaDaComanda(instante: Date = new Date()): string {
  return new Date(instante.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Formas que o caixa confere no fechamento (o que foi pago pelo app só aparece como informação). */
export const FORMAS_CONFERIDAS = ['dinheiro', 'debito', 'credito', 'pix'] as const;
export type FormaConferida = (typeof FORMAS_CONFERIDAS)[number];

/**
 * Diferença entre o contado e o esperado em cada forma (positivo = sobrou, negativo = faltou).
 * Forma que não foi contada fica null.
 */
export function diferencasDoCaixa(
  esperado: Record<FormaConferida, number>,
  contado: Partial<Record<FormaConferida, number | null>>,
): { porForma: Record<FormaConferida, number | null>; totalCentavos: number } {
  const porForma = Object.fromEntries(
    FORMAS_CONFERIDAS.map((f) => {
      const c = contado[f];
      return [f, c == null ? null : c - esperado[f]];
    }),
  ) as Record<FormaConferida, number | null>;
  const totalCentavos = Object.values(porForma).reduce<number>((t, d) => t + (d ?? 0), 0);
  return { porForma, totalCentavos };
}
