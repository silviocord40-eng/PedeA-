import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ItemCardapio } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';

export interface Escolha {
  itemId: string;
  nome: string;
  quantidade: number;
  adicionais: string[];
  adicionaisTexto: string;
  precoUnitarioCentavos: number;
}

/** Item do cardápio que abre para escolher adicionais e quantidade. */
export function ItemParaEscolher({ item, aoAdicionar }: { item: ItemCardapio; aoAdicionar: (e: Escolha) => void }) {
  const tema = useTheme();
  const [aberto, setAberto] = useState(false);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [quantidade, setQuantidade] = useState(1);

  const todos = item.grupos.flatMap((g) => g.adicionais);
  const extras = todos.filter((a) => escolhidos.includes(a.id)).reduce((t, a) => t + a.precoCentavos, 0);
  const faltando = item.grupos.find((g) => g.adicionais.filter((a) => escolhidos.includes(a.id)).length < g.minimo);

  function alternar(grupoId: string, adicionalId: string) {
    const grupo = item.grupos.find((g) => g.id === grupoId)!;
    const doGrupo = escolhidos.filter((id) => grupo.adicionais.some((a) => a.id === id));
    if (escolhidos.includes(adicionalId)) {
      setEscolhidos(escolhidos.filter((id) => id !== adicionalId));
    } else if (grupo.maximo === 1) {
      setEscolhidos([...escolhidos.filter((id) => !doGrupo.includes(id)), adicionalId]);
    } else if (doGrupo.length < grupo.maximo) {
      setEscolhidos([...escolhidos, adicionalId]);
    }
  }

  function adicionar() {
    aoAdicionar({
      itemId: item.id,
      nome: item.nome,
      quantidade,
      adicionais: escolhidos,
      adicionaisTexto: todos
        .filter((a) => escolhidos.includes(a.id))
        .map((a) => a.nome)
        .join(', '),
      precoUnitarioCentavos: item.precoCentavos + extras,
    });
    setAberto(false);
    setEscolhidos([]);
    setQuantidade(1);
  }

  return (
    <View style={[estilos.item, { borderTopColor: tema.border }]}>
      <Pressable accessibilityRole="button" onPress={() => setAberto(!aberto)} style={estilos.cabecalho}>
        {item.fotoUrl ? <Miniatura url={item.fotoUrl} tamanho={64} /> : null}
        <View style={{ flex: 1 }}>
          <ThemedText>{item.nome}</ThemedText>
          {item.descricao ? (
            <ThemedText type="small" themeColor="textSecondary">
              {item.descricao}
            </ThemedText>
          ) : null}
          {item.tempoPreparoMin ? (
            <ThemedText type="small" themeColor="textSecondary">
              Preparo: {item.tempoPreparoMin} min
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="smallBold">{formatarPreco(item.precoCentavos)}</ThemedText>
      </Pressable>

      {aberto ? (
        <View style={{ gap: Spacing.two }}>
          {item.grupos.map((g) => (
            <View key={g.id} style={{ gap: Spacing.one }}>
              <ThemedText type="smallBold">
                {g.nome}{' '}
                <ThemedText type="small" themeColor="textSecondary">
                  {g.minimo > 0
                    ? `(obrigatório, escolha ${g.minimo === g.maximo ? g.minimo : `${g.minimo} a ${g.maximo}`})`
                    : `(opcional, até ${g.maximo})`}
                </ThemedText>
              </ThemedText>
              {g.adicionais.map((a) => {
                const marcado = escolhidos.includes(a.id);
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole={g.maximo === 1 ? 'radio' : 'checkbox'}
                    accessibilityState={{ checked: marcado }}
                    accessibilityLabel={a.nome}
                    onPress={() => alternar(g.id, a.id)}
                    style={[estilos.opcao, { borderColor: marcado ? tema.primary : tema.border }]}>
                    <ThemedText type="small" style={{ flex: 1 }}>
                      {marcado ? '● ' : '○ '}
                      {a.nome}
                    </ThemedText>
                    {a.precoCentavos ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        + {formatarPreco(a.precoCentavos)}
                      </ThemedText>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View style={estilos.quantidade}>
            <Botao titulo="−" variante="secundario" onPress={() => setQuantidade(Math.max(1, quantidade - 1))} />
            <ThemedText type="smallBold">{quantidade}</ThemedText>
            <Botao titulo="+" variante="secundario" onPress={() => setQuantidade(Math.min(50, quantidade + 1))} />
          </View>
          <Botao
            titulo={
              faltando
                ? `Escolha: ${faltando.nome}`
                : `Adicionar ${formatarPreco((item.precoCentavos + extras) * quantidade)}`
            }
            onPress={adicionar}
            desativado={!!faltando}
          />
        </View>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two, gap: Spacing.two },
  cabecalho: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  opcao: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: Spacing.two },
  quantidade: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, justifyContent: 'center' },
});
