export interface Ponto {
  latitude: number;
  longitude: number;
}

/**
 * Como o restaurante cobra a entrega.
 * - Taxa fixa: `porKmCentavos` null; todo pedido paga `taxaBaseCentavos`.
 * - Por distância: `taxaBaseCentavos` cobre os primeiros `inclusoMetros`; cada km começado depois disso soma
 *   `porKmCentavos`. Ex.: R$ 5,00 até 2 km e R$ 1,50 por km a mais: 3,4 km custam R$ 5,00 + 2 × R$ 1,50 = R$ 8,00.
 * `raioMetros` (opcional) é a distância máxima que o restaurante entrega.
 */
export interface RegraTaxaEntrega {
  taxaBaseCentavos: number;
  porKmCentavos: number | null;
  inclusoMetros: number;
  raioMetros: number | null;
}

const RAIO_TERRA_METROS = 6_371_000;

/** Distância em linha reta entre dois pontos do mapa, em metros (fórmula de haversine). */
export function distanciaMetros(a: Ponto, b: Ponto): number {
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * RAIO_TERRA_METROS * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function cobraPorDistancia(regra: RegraTaxaEntrega): boolean {
  return regra.porKmCentavos !== null;
}

export type TaxaCalculada = { foraDoRaio: false; taxaCentavos: number } | { foraDoRaio: true; raioMetros: number };

/** Taxa de entrega para uma distância. Com taxa fixa, a distância só importa para o raio. */
export function calcularTaxaEntrega(regra: RegraTaxaEntrega, distancia: number): TaxaCalculada {
  if (regra.raioMetros !== null && distancia > regra.raioMetros) {
    return { foraDoRaio: true, raioMetros: regra.raioMetros };
  }
  if (regra.porKmCentavos === null) return { foraDoRaio: false, taxaCentavos: regra.taxaBaseCentavos };
  const kmAMais = Math.ceil(Math.max(0, distancia - regra.inclusoMetros) / 1000);
  return { foraDoRaio: false, taxaCentavos: regra.taxaBaseCentavos + kmAMais * regra.porKmCentavos };
}

/** "850 m", "3,4 km". */
export function formatarDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros / 10) * 10} m`;
  const km = Math.round(metros / 100) / 10;
  return `${km.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
}

/**
 * Entrega grátis: pedidos a partir de `minimoCentavos` (o valor dos produtos, já com descontos e brindes) não pagam
 * taxa de entrega. null = sem entrega grátis.
 */
export function entregaGratis(subtotalCentavos: number, minimoCentavos: number | null): boolean {
  return minimoCentavos !== null && subtotalCentavos >= minimoCentavos;
}
