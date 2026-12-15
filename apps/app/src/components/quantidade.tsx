import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** − 2 + : com 1 unidade, o botão da esquerda vira a lixeira e remove o item do pedido. */
export function Quantidade({
  nome,
  quantidade,
  aoMudar,
}: {
  nome: string;
  quantidade: number;
  aoMudar: (quantidade: number) => void;
}) {
  const tema = useTheme();
  const ultimo = quantidade <= 1;
  const botao = {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tema.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.two }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={ultimo ? `Remover ${nome}` : `Diminuir ${nome}`}
        hitSlop={6}
        onPress={() => aoMudar(quantidade - 1)}
        style={({ pressed }) => [botao, pressed && { backgroundColor: tema.backgroundElement }]}>
        <Ionicons name={ultimo ? 'trash-outline' : 'remove'} size={18} color={ultimo ? '#E03131' : tema.text} />
      </Pressable>
      <ThemedText
        type="smallBold"
        style={{ minWidth: 24, textAlign: 'center' }}
        accessibilityLabel={`${quantidade} unidades`}>
        {quantidade}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Aumentar ${nome}`}
        hitSlop={6}
        onPress={() => aoMudar(quantidade + 1)}
        style={({ pressed }) => [
          botao,
          { borderColor: tema.primary },
          pressed && { backgroundColor: tema.backgroundElement },
        ]}>
        <Ionicons name="add" size={18} color={tema.primary} />
      </Pressable>
    </View>
  );
}
