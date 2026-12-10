import Ionicons from '@expo/vector-icons/Ionicons';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Cardapio, SaldoFidelidade } from '@/lib/api';
import { textoFidelidade } from '@/lib/fidelidade';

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
  const comPrograma = fidelidade ? secoes.flatMap((s) => s.itens).filter((i) => i.fidelidadeMeta) : [];
  return (
    <>
      {comPrograma.length ? <AvisoFidelidade itens={comPrograma} saldos={fidelidade!} /> : null}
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

/** No topo do cardápio de entrega: quais produtos dão brinde e, com login, os brindes já ganhos. */
function AvisoFidelidade({
  itens,
  saldos,
}: {
  itens: { id: string; nome: string; fidelidadeMeta?: number | null }[];
  saldos: Record<string, SaldoFidelidade>;
}) {
  const tema = useTheme();
  const ganhos = itens.reduce((t, i) => t + (saldos[i.id]?.disponiveis ?? 0), 0);
  return (
    <View
      style={{
        borderRadius: 16,
        padding: Spacing.three,
        gap: Spacing.one,
        backgroundColor: tema.success + '14',
        borderWidth: 1,
        borderColor: tema.success + '55',
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Ionicons name="gift" size={24} color={tema.success} />
        <ThemedText type="smallBold" style={{ color: tema.success, flex: 1, fontSize: 17 }}>
          Programa de fidelidade
        </ThemedText>
      </View>
      {itens.map((i) => (
        <ThemedText key={i.id} type="small">
          • {i.nome}: {textoFidelidade(i.fidelidadeMeta!).toLowerCase()}
          {saldos[i.id]?.disponiveis
            ? ` (você tem ${saldos[i.id].disponiveis} grátis)`
            : saldos[i.id]?.progresso
              ? ` (você tem ${saldos[i.id].progresso} de ${i.fidelidadeMeta})`
              : ''}
        </ThemedText>
      ))}
      <ThemedText type="small" themeColor="textSecondary">
        {ganhos
          ? 'Você tem prêmio para usar! Escolha o produto e confirme o brinde no carrinho.'
          : 'Valem os pedidos de entrega e retirada. Procure o selo Fidelidade nos produtos.'}
      </ThemedText>
    </View>
  );
}
