import { describe, expect, it } from 'vitest';
import { saldoFidelidade, textoFidelidade } from './fidelidade.js';

describe('fidelidade', () => {
  it('conta o progresso rumo ao próximo brinde', () => {
    expect(saldoFidelidade(10, 0, 0)).toEqual({ meta: 10, progresso: 0, faltam: 10, disponiveis: 0, aCaminho: 0 });
    expect(saldoFidelidade(10, 7, 0)).toEqual({ meta: 10, progresso: 7, faltam: 3, disponiveis: 0, aCaminho: 0 });
  });

  it('a cada meta completa ganha 1 brinde, descontando os já usados', () => {
    expect(saldoFidelidade(10, 10, 0).disponiveis).toBe(1);
    expect(saldoFidelidade(10, 23, 0)).toEqual({ meta: 10, progresso: 3, faltam: 7, disponiveis: 2, aCaminho: 0 });
    expect(saldoFidelidade(10, 23, 2).disponiveis).toBe(0);
  });

  it('nunca fica negativo se o dono aumentar a meta depois', () => {
    expect(saldoFidelidade(20, 15, 1).disponiveis).toBe(0);
  });

  it('mostra o que está a caminho sem contar antes da entrega', () => {
    expect(saldoFidelidade(10, 7, 0, 2)).toEqual({ meta: 10, progresso: 7, faltam: 3, disponiveis: 0, aCaminho: 2 });
    expect(saldoFidelidade(10, 9, 0, 3).disponiveis).toBe(0);
  });

  it('texto do selo', () => {
    expect(textoFidelidade(5)).toBe('Compre 5, ganhe 1 grátis');
  });
});
