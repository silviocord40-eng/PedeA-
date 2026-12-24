import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** A partir desta quantidade de opções aparece a busca por nome. */
const MINIMO_PARA_BUSCA = 8;

const semAcento = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Escolha única numa linha só: toca para abrir a lista, que rola por dentro e não estica a tela.
 * Para listas que crescem com a loja (ex.: garçons); com poucas opções fixas, use Pilulas.
 */
export function Seletor<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoEscolher,
  vazio = 'Escolher',
  desativado = false,
}: {
  rotulo: string;
  opcoes: { valor: T; rotulo: string; detalhe?: string }[];
  valor: T | null;
  aoEscolher: (v: T) => void;
  /** Texto do campo enquanto nada foi escolhido. */
  vazio?: string;
  desativado?: boolean;
}) {
  const tema = useTheme();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const atual = opcoes.find((o) => o.valor === valor);
  const visiveis = opcoes.filter((o) => semAcento(o.rotulo).includes(semAcento(busca.trim())));

  function alternar() {
    setBusca('');
    setAberto(!aberto);
  }

  return (
    <View style={[estilos.caixa, { borderColor: tema.border, opacity: desativado ? 0.6 : 1 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${rotulo}: ${atual?.rotulo ?? vazio}`}
        accessibilityState={{ expanded: aberto, disabled: desativado }}
        disabled={desativado}
        onPress={alternar}
        style={estilos.linha}>
        <ThemedText type="small" themeColor="textSecondary">
          {rotulo}
        </ThemedText>
        <ThemedText type="smallBold" numberOfLines={1} style={estilos.escolhido}>
          {atual?.rotulo ?? vazio}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {aberto ? '▴' : '▾'}
        </ThemedText>
      </Pressable>
      {aberto ? (
        <View style={{ borderTopWidth: 1, borderTopColor: tema.border }}>
          {opcoes.length >= MINIMO_PARA_BUSCA ? (
            <TextInput
              accessibilityLabel={`Buscar ${rotulo.toLowerCase()}`}
              placeholder="Buscar pelo nome"
              placeholderTextColor={tema.textSecondary}
              autoCorrect={false}
              value={busca}
              onChangeText={setBusca}
              style={[estilos.busca, { color: tema.text, borderBottomColor: tema.border }]}
            />
          ) : null}
          <ScrollView style={estilos.lista} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {visiveis.map((o) => {
              const ativa = o.valor === valor;
              return (
                <Pressable
                  key={o.valor}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: ativa, disabled: desativado }}
                  disabled={desativado}
                  onPress={() => {
                    alternar();
                    if (!ativa) aoEscolher(o.valor);
                  }}
                  style={estilos.linha}>
                  <ThemedText
                    type={ativa ? 'smallBold' : 'small'}
                    numberOfLines={1}
                    style={[estilos.opcao, ativa ? { color: tema.primary } : null]}>
                    {o.rotulo}
                  </ThemedText>
                  {o.detalhe ? (
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1} style={estilos.detalhe}>
                      {o.detalhe}
                    </ThemedText>
                  ) : null}
                </Pressable>
              );
            })}
            {visiveis.length === 0 ? (
              <View style={estilos.linha}>
                <ThemedText type="small" themeColor="textSecondary">
                  Ninguém com esse nome.
                </ThemedText>
              </View>
            ) : null}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  caixa: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
  },
  escolhido: { flex: 1, textAlign: 'right' },
  // 16 de fonte: abaixo disso o Safari do iPhone dá zoom ao tocar no campo.
  busca: { fontSize: 16, paddingHorizontal: Spacing.three, paddingVertical: 10, borderBottomWidth: 1 },
  // Cinco linhas e meia: a linha cortada mostra que a lista rola.
  lista: { maxHeight: 242 },
  opcao: { flex: 1 },
  detalhe: { flexShrink: 1, maxWidth: '55%' },
});
