/**
 * Estoque dos produtos do cardápio (opcional, produto por produto). Serve para o que é contado em unidades:
 * bebidas, sobremesas prontas, marmitas do dia... Sem estoque informado (null), o produto não é controlado.
 */

/** Avisa para repor quando restam estas unidades, se o restaurante não escolher outro número. */
export const ESTOQUE_MINIMO_PADRAO = 5;
export const ESTOQUE_MAXIMO = 1_000_000;

export interface EstoqueItem {
  estoque?: number | null;
  estoqueMinimo?: number | null;
}

/** Acabou: some do cardápio do cliente até o restaurante repor. */
export function esgotado(item: EstoqueItem): boolean {
  return item.estoque != null && item.estoque <= 0;
}

/** Está no mínimo ou abaixo dele: entra no aviso "Repor estoque". */
export function precisaRepor(item: EstoqueItem): boolean {
  return item.estoque != null && item.estoque <= (item.estoqueMinimo ?? ESTOQUE_MINIMO_PADRAO);
}
