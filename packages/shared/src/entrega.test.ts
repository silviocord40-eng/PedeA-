import { describe, expect, it } from 'vitest';
import { calcularTaxaEntrega, distanciaMetros, entregaGratis, formatarDistancia, type RegraTaxaEntrega } from './entrega.js';

const porKm: RegraTaxaEntrega = { taxaBaseCentavos: 500, porKmCentavos: 150, inclusoMetros: 2000, raioMetros: 8000 };

describe('distância', () => {
  it('mede em linha reta, em metros', () => {
    // Dois pontos de Vila Velha a cerca de 1,2 km um do outro.
    const d = distanciaMetros({ latitude: -20.3355, longitude: -40.2817 }, { latitude: -20.3297, longitude: -40.2914 });
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1300);
    expect(distanciaMetros({ latitude: -20.3, longitude: -40.3 }, { latitude: -20.3, longitude: -40.3 })).toBe(0);
  });

  it('formata para o cliente', () => {
    expect(formatarDistancia(847)).toBe('850 m');
    expect(formatarDistancia(3420)).toBe('3,4 km');
    expect(formatarDistancia(5000)).toBe('5 km');
  });
});

describe('taxa de entrega', () => {
  it('taxa fixa não depende da distância', () => {
    const fixa = { ...porKm, porKmCentavos: null, raioMetros: null };
    expect(calcularTaxaEntrega(fixa, 100)).toEqual({ foraDoRaio: false, taxaCentavos: 500 });
    expect(calcularTaxaEntrega(fixa, 20000)).toEqual({ foraDoRaio: false, taxaCentavos: 500 });
  });

  it('cobra a base até a distância incluída', () => {
    expect(calcularTaxaEntrega(porKm, 0)).toEqual({ foraDoRaio: false, taxaCentavos: 500 });
    expect(calcularTaxaEntrega(porKm, 2000)).toEqual({ foraDoRaio: false, taxaCentavos: 500 });
  });

  it('soma cada km começado depois disso', () => {
    expect(calcularTaxaEntrega(porKm, 2001)).toEqual({ foraDoRaio: false, taxaCentavos: 650 });
    expect(calcularTaxaEntrega(porKm, 3400)).toEqual({ foraDoRaio: false, taxaCentavos: 800 });
    expect(calcularTaxaEntrega(porKm, 8000)).toEqual({ foraDoRaio: false, taxaCentavos: 1400 });
  });

  it('recusa fora do raio de entrega', () => {
    expect(calcularTaxaEntrega(porKm, 8001)).toEqual({ foraDoRaio: true, raioMetros: 8000 });
  });
});

describe('entrega grátis', () => {
  it('vale a partir do valor mínimo do pedido', () => {
    expect(entregaGratis(4999, 5000)).toBe(false);
    expect(entregaGratis(5000, 5000)).toBe(true);
    expect(entregaGratis(9000, null)).toBe(false);
  });
});
