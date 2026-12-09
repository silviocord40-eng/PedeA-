import { ThemedText } from '@/components/themed-text';
import { Cartao } from '@/components/ui';
import type { Cardapio } from '@/lib/api';

import { type Escolha, ItemParaEscolher } from './escolher-item';

/** Cardápio para quem vai pedir (delivery ou mesa). */
export function CardapioCliente({ cardapio, aoAdicionar }: { cardapio: Cardapio; aoAdicionar: (e: Escolha) => void }) {
  const secoes = [
    ...cardapio.categorias,
    ...(cardapio.semCategoria.length ? [{ id: 'outros', nome: 'Outros', itens: cardapio.semCategoria }] : []),
  ];
  if (secoes.length === 0) {
    return (
      <ThemedText themeColor="textSecondary">Este restaurante ainda não publicou o cardápio.</ThemedText>
    );
  }
  return (
    <>
      {secoes.map((s) => (
        <Cartao key={s.id}>
          <ThemedText type="smallBold">{s.nome}</ThemedText>
          {s.itens.map((item) => (
            <ItemParaEscolher key={item.id} item={item} aoAdicionar={aoAdicionar} />
          ))}
        </Cartao>
      ))}
    </>
  );
}
