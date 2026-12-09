import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Peças dos painéis de números (métricas do restaurante e painel do administrador). */

export function Filtro<T extends string>({
  opcoes,
  valor,
  aoMudar,
  rotulo,
}: {
  opcoes: { valor: T; rotulo: string }[];
  valor: T;
  aoMudar: (v: T) => void;
  rotulo: string;
}) {
  const tema = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={rotulo} style={estilos.chips}>
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ checked: ativo }}
            onPress={() => aoMudar(o.valor)}
            style={[
              estilos.chip,
              {
                borderColor: ativo ? tema.primary : tema.border,
                backgroundColor: ativo ? tema.primary : 'transparent',
              },
            ]}>
            <ThemedText type="small" style={{ color: ativo ? tema.onPrimary : tema.text }}>
              {o.rotulo}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Numero({
  rotulo,
  valor,
  nota,
  pequeno,
}: {
  rotulo: string;
  valor: string;
  nota?: string;
  pequeno?: boolean;
}) {
  const tema = useTheme();
  return (
    <View style={[estilos.numero, { backgroundColor: tema.backgroundElement }]}>
      <ThemedText type="small" themeColor="textSecondary">
        {rotulo}
      </ThemedText>
      <ThemedText
        type={pequeno ? 'smallBold' : 'subtitle'}
        numberOfLines={2}
        style={pequeno ? undefined : { fontSize: 22, lineHeight: 28 }}>
        {valor}
      </ThemedText>
      {nota ? (
        <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 12, lineHeight: 16 }}>
          {nota}
        </ThemedText>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  numero: { flexBasis: '47%', flexGrow: 1, borderRadius: 12, padding: Spacing.three, gap: 2 },
});
