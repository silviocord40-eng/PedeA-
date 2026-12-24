import { describe, expect, it } from 'vitest';
import { esgotado, precisaRepor } from './estoque.js';

describe('estoque dos produtos', () => {
  it('sem estoque informado, o produto não é controlado', () => {
    expect(esgotado({ estoque: null })).toBe(false);
    expect(precisaRepor({ estoque: null, estoqueMinimo: 10 })).toBe(false);
  });
  it('esgota no zero, inclusive quando vendeu além do estoque', () => {
    expect(esgotado({ estoque: 1 })).toBe(false);
    expect(esgotado({ estoque: 0 })).toBe(true);
    expect(esgotado({ estoque: -2 })).toBe(true);
  });
  it('avisa para repor no mínimo escolhido, ou em 5 se não escolher', () => {
    expect(precisaRepor({ estoque: 5 })).toBe(true);
    expect(precisaRepor({ estoque: 6 })).toBe(false);
    expect(precisaRepor({ estoque: 6, estoqueMinimo: 10 })).toBe(true);
    expect(precisaRepor({ estoque: 1, estoqueMinimo: 0 })).toBe(false);
  });
});
