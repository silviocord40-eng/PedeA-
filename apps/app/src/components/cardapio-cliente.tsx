import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import type { Cardapio, SaldoFidelidade } from '@/lib/api';

import { ItemParaEscolher, type Selecao } from './escolher-item';

/** Cardápio para quem vai pedir (link do restaurante ou mesa): o cliente marca a quantidade de cada produto. */
export function CardapioCliente({
  cardapio,
  selecao,
  aoMudar,
  fidelidade,
}: {
  cardapio: Cardapio;
  selecao: Selecao;
  aoMudar: (s: Selecao) => void;
  /** Delivery e retirada: mostra o programa de fidelidade, com o saldo do cliente logado por produto. */
  fidelidade?: Record<string, SaldoFidelidade>;
}) {
  const secoes = [
    ...cardapio.categorias,
    ...(cardapio.semCategoria.length ? [{ id: 'outros', nome: 'Outros', itens: cardapio.semCategoria }] : []),
  ].filter((s) => s.itens.length > 0);
  if (secoes.length === 0) {
    return <ThemedText themeColor="textSecondary">Este restaurante ainda não publicou o cardápio.</ThemedText>;
  }
  return (
    <>
      {secoes.map((s) => (
        <View key={s.id} style={{ gap: Spacing.two }}>
          <ThemedText type="subtitle" style={{ fontSize: 22, lineHeight: 28 }}>
            {s.nome}
          </ThemedText>
          {s.itens.map((item) => (
            <ItemParaEscolher
              key={item.id}
              item={item}
              escolha={selecao[item.id]}
              aoMudar={(e) => aoMudar({ ...selecao, [item.id]: e })}
              mostrarFidelidade={!!fidelidade}
              saldo={fidelidade?.[item.id]}
            />
          ))}
        </View>
      ))}
    </>
  );
}
