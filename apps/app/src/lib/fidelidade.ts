import { useEffect, useState } from 'react';

import { api, type SaldoFidelidade } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

/** "Compre 10, ganhe 1 grátis" (mesmo texto de @pedeai/shared). */
export const textoFidelidade = (meta: number) => `Compre ${meta}, ganhe 1 grátis`;

/** Saldo do cliente logado no programa de fidelidade da loja, por produto. Sem login, vazio. */
export function useFidelidade(restauranteId: string | null | undefined): Record<string, SaldoFidelidade> {
  const { token } = useSessao();
  const [saldos, setSaldos] = useState<Record<string, SaldoFidelidade>>({});
  useEffect(() => {
    if (!token || !restauranteId) {
      setSaldos({});
      return;
    }
    api<SaldoFidelidade[]>(`/lojas/${restauranteId}/fidelidade`, { token })
      .then((lista) => setSaldos(Object.fromEntries(lista.map((s) => [s.itemId, s]))))
      .catch(() => setSaldos({}));
  }, [token, restauranteId]);
  return saldos;
}

/**
 * Brindes que cabem no carrinho e o desconto deles, como o servidor calcula: cada brinde deixa 1 unidade
 * do produto de graça (os adicionais continuam cobrados).
 */
export function descontoDosBrindes(
  linhas: { itemId: string; quantidade: number }[],
  saldos: Record<string, SaldoFidelidade>,
  precoBase: Record<string, number>,
): { centavos: number; itens: { itemId: string; nome: string; quantidade: number }[] } {
  const restantes = Object.fromEntries(Object.values(saldos).map((s) => [s.itemId, s.disponiveis]));
  const porItem: Record<string, number> = {};
  let centavos = 0;
  for (const l of linhas) {
    const gratis = Math.min(restantes[l.itemId] ?? 0, l.quantidade);
    if (gratis <= 0) continue;
    restantes[l.itemId] -= gratis;
    porItem[l.itemId] = (porItem[l.itemId] ?? 0) + gratis;
    centavos += gratis * (precoBase[l.itemId] ?? 0);
  }
  return {
    centavos,
    itens: Object.entries(porItem).map(([id, quantidade]) => ({ itemId: id, nome: saldos[id]?.nome ?? '', quantidade })),
  };
}
