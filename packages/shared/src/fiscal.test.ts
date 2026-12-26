import { describe, expect, it } from 'vitest';
import { codigosDoProduto, faltaNosCodigos, lerCodigoFiscal, ratear } from './fiscal.js';

const PADRAO = { ncm: '21069090', cfop: '5102', csosn: '102', cest: null, origem: '0' };

describe('códigos de imposto', () => {
  it('aceita com pontos e recusa fora do formato', () => {
    expect(lerCodigoFiscal('ncm', '2106.90.90')).toBe('21069090');
    expect(lerCodigoFiscal('cest', '03.021.00')).toBe('0302100');
    expect(() => lerCodigoFiscal('ncm', '2106')).toThrow('8 números');
    expect(() => lerCodigoFiscal('cfop', '6102')).toThrow('começa com 5');
    expect(() => lerCodigoFiscal('csosn', '101')).toThrow('CSOSN');
  });

  it('o produto vale mais que o padrão da loja', () => {
    expect(codigosDoProduto(null, PADRAO)).toEqual(PADRAO);
    const cerveja = codigosDoProduto({ ncm: '22030000', cfop: '5405', csosn: '500' }, { ...PADRAO, cest: '1234567' });
    expect(cerveja).toEqual({ ncm: '22030000', cfop: '5405', csosn: '500', cest: null, origem: '0' });
    expect(faltaNosCodigos(cerveja)).toEqual(['CEST']);
    expect(faltaNosCodigos({ ncm: null, cfop: null, csosn: null, cest: null, origem: null })).toEqual([
      'NCM',
      'CFOP',
      'CSOSN',
    ]);
  });

  it('rateia sem perder centavo', () => {
    expect(ratear(1000, [1, 1, 1])).toEqual([333, 334, 333]);
    expect(ratear(700, [2500, 0, 500]).reduce((a, b) => a + b)).toBe(700);
    expect(ratear(500, [0])).toEqual([0]);
  });
});
