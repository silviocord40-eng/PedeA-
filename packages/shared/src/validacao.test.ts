import { describe, expect, it } from 'vitest';
import { formatarCnpj, normalizarCnpj, normalizarTelefone } from './validacao.js';

describe('normalizarTelefone', () => {
  it('aceita celular com ou sem +55 e máscara', () => {
    expect(normalizarTelefone('(27) 99988-7766')).toBe('+5527999887766');
    expect(normalizarTelefone('+55 27 99988 7766')).toBe('+5527999887766');
    expect(normalizarTelefone('27999887766')).toBe('+5527999887766');
  });

  it('recusa fixo, número curto e DDD inválido', () => {
    expect(normalizarTelefone('(27) 3322-1100')).toBeNull();
    expect(normalizarTelefone('99988-7766')).toBeNull();
    expect(normalizarTelefone('(01) 99988-7766')).toBeNull();
  });
});

describe('normalizarCnpj', () => {
  it('aceita CNPJ válido com ou sem máscara', () => {
    expect(normalizarCnpj('11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizarCnpj('11222333000181')).toBe('11222333000181');
  });

  it('recusa dígito verificador errado e números repetidos', () => {
    expect(normalizarCnpj('11.222.333/0001-82')).toBeNull();
    expect(normalizarCnpj('11111111111111')).toBeNull();
    expect(normalizarCnpj('123')).toBeNull();
  });

  it('formata para exibição', () => {
    expect(formatarCnpj('11222333000181')).toBe('11.222.333/0001-81');
  });
});

import { lerPreco } from './validacao.js';

describe('lerPreco', () => {
  it('aceita vírgula, ponto, centavos opcionais e R$', () => {
    expect(lerPreco('25,90')).toBe(2590);
    expect(lerPreco('25.9')).toBe(2590);
    expect(lerPreco('R$ 89')).toBe(8900);
    expect(lerPreco('0,50')).toBe(50);
  });

  it('recusa texto que não é preço', () => {
    expect(lerPreco('')).toBeNull();
    expect(lerPreco('abc')).toBeNull();
    expect(lerPreco('10,999')).toBeNull();
    expect(lerPreco('-5')).toBeNull();
  });
});
