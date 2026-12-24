import type { ItemCardapio } from '@/lib/api';

/** Mesmas regras de @pedeai/shared (estoque.ts). */
export const ESTOQUE_MINIMO_PADRAO = 5;

export const esgotado = (i: ItemCardapio) => i.estoque != null && i.estoque <= 0;

export const precisaRepor = (i: ItemCardapio) =>
  i.estoque != null && i.estoque <= (i.estoqueMinimo ?? ESTOQUE_MINIMO_PADRAO);

export function textoEstoque(estoque: number): string {
  if (estoque < 0) return `vendeu ${-estoque} além do estoque`;
  if (estoque === 0) return 'sem estoque';
  return estoque === 1 ? '1 em estoque' : `${estoque} em estoque`;
}
