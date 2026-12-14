import { useCallback, useEffect, useState } from 'react';

import { api, type SaldoFidelidade } from '@/lib/api';
import { useSessao } from '@/lib/sessao';
import { useMeusPedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/** "Compre 10, ganhe 1 grátis" (mesmo texto de @pedeai/shared). */
export const textoFidelidade = (meta: number) => `Compre ${meta}, ganhe 1 grátis`;

/**
 * Saldo do cliente logado no programa de fidelidade da loja, por produto. Sem login, vazio.
 * Atualiza sozinho, em tempo real, a cada pedido novo ou mudança de status dos pedidos do cliente.
 */
export function useFidelidade(restauranteId: string | null | undefined): Record<string, SaldoFidelidade> {
  const { token } = useSessao();
  const [saldos, setSaldos] = useState<Record<string, SaldoFidelidade>>({});
  const carregar = useCallback(() => {
    if (!token || !restauranteId) {
      setSaldos({});
      return;
    }
    api<SaldoFidelidade[]>(`/lojas/${restauranteId}/fidelidade`, { token })
      .then((lista) => setSaldos(Object.fromEntries(lista.map((s) => [s.itemId, s]))))
      .catch(() => setSaldos({}));
  }, [token, restauranteId]);
  useEffect(carregar, [carregar]);
  useMeusPedidosAoVivo(restauranteId ? token : null, carregar);
  return saldos;
}

/**
 * Unidades já pedidas e ainda não entregues: aparecem na hora em que o cliente pede e passam a contar
 * quando o pedido chega. Ex.: "+2 no pedido a caminho. Quando chegar, faltam só 3 para o brinde."
 */
export function textoACaminho(s: Pick<SaldoFidelidade, 'aCaminho' | 'faltam' | 'disponiveis'>): string | null {
  if (!s.aCaminho) return null;
  const pedido = `+${s.aCaminho} no pedido a caminho.`;
  // Com prêmio a usar, o cartão já está completo: o que vem a caminho conta para o próximo.
  if (s.disponiveis) return `${pedido} Quando ele chegar, conta para o próximo prêmio.`;
  const restam = s.faltam - s.aCaminho;
  if (restam <= 0) return `${pedido} Quando ele chegar, você ganha o brinde!`;
  return `${pedido} Quando ele chegar, ${restam === 1 ? 'falta só 1' : `faltam só ${restam}`} para o brinde.`;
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
