import { describe, expect, it } from 'vitest';
import {
  diasRestantesDeTeste,
  formatarPreco,
  lojaPodeVender,
  PRECO_PLANO_CENTAVOS,
  statusAssinatura,
} from './assinatura.js';

const dia = (d: number) => new Date(Date.UTC(2027, 0, d, 12));
const cadastro = dia(1);

describe('assinatura do restaurante', () => {
  it('custa R$ 89,00 por mês', () => {
    expect(formatarPreco(PRECO_PLANO_CENTAVOS).replace(/\s/g, ' ')).toBe('R$ 89,00');
  });

  it('fica em teste grátis nos primeiros 30 dias', () => {
    expect(statusAssinatura({ testeIniciadoEm: cadastro, pagoAte: null }, dia(30))).toBe('teste');
    expect(diasRestantesDeTeste(cadastro, dia(21))).toBe(10);
  });

  it('bloqueia a loja que não assinou ao fim do teste', () => {
    const situacao = { testeIniciadoEm: cadastro, pagoAte: null };
    expect(statusAssinatura(situacao, dia(31))).toBe('bloqueada');
    expect(lojaPodeVender(situacao, dia(31))).toBe(false);
  });

  it('fica ativa enquanto a mensalidade está paga', () => {
    expect(statusAssinatura({ testeIniciadoEm: cadastro, pagoAte: dia(61) }, dia(45))).toBe('ativa');
  });

  it('dá 3 dias de carência quando uma mensalidade não é paga', () => {
    const situacao = { testeIniciadoEm: cadastro, pagoAte: dia(61) };
    expect(statusAssinatura(situacao, dia(63))).toBe('carencia');
    expect(lojaPodeVender(situacao, dia(64))).toBe(true);
    expect(statusAssinatura(situacao, dia(65))).toBe('bloqueada');
  });
});
