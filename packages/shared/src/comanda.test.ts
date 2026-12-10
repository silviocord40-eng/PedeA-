import { describe, expect, it } from 'vitest';
import { calcularTroco, diaDaComanda, formaSugerida } from './comanda.js';

describe('comanda', () => {
  it('sugere a forma conforme o que o cliente escolheu ao pedir', () => {
    expect(formaSugerida('pix')).toBe('app');
    expect(formaSugerida('cartao')).toBe('app');
    expect(formaSugerida('dinheiro')).toBe('dinheiro');
    expect(formaSugerida('credito_entrega')).toBe('credito');
    expect(formaSugerida(null)).toBeNull();
  });

  it('calcula o troco no dinheiro e recusa valor menor que o total', () => {
    expect(calcularTroco(4590, 'dinheiro', 5000)).toEqual({ recebidoCentavos: 5000, trocoCentavos: 410 });
    expect(calcularTroco(4590, 'dinheiro')).toEqual({ recebidoCentavos: 4590, trocoCentavos: 0 });
    expect(() => calcularTroco(4590, 'dinheiro', 4000)).toThrow('menor');
    expect(calcularTroco(4590, 'debito')).toEqual({ recebidoCentavos: 4590, trocoCentavos: 0 });
    expect(() => calcularTroco(4590, 'pix', 5000)).toThrow();
  });

  it('o dia da comanda vira à meia-noite de Vila Velha', () => {
    expect(diaDaComanda(new Date('2026-12-10T02:59:00Z'))).toBe('2026-12-09');
    expect(diaDaComanda(new Date('2026-12-10T03:00:00Z'))).toBe('2026-12-10');
  });
});

describe('fechamento do caixa', () => {
  it('compara o contado com o esperado; forma não contada fica de fora', async () => {
    const { diferencasDoCaixa } = await import('./comanda.js');
    const esperado = { dinheiro: 15000, debito: 8000, credito: 0, pix: 3000 };
    expect(diferencasDoCaixa(esperado, { dinheiro: 14500, debito: 8000 })).toEqual({
      porForma: { dinheiro: -500, debito: 0, credito: null, pix: null },
      totalCentavos: -500,
    });
  });
});
