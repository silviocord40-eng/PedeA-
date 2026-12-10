import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { useSessao } from '@/lib/sessao';

/** Engrenagem no cabeçalho, para quem está logado: meu perfil, trocar senha e sair. */
export function BotaoConfiguracoes() {
  const { usuario } = useSessao();
  const tema = useTheme();
  if (!usuario) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Configurações"
      hitSlop={10}
      onPress={() => router.push('/configuracoes')}
      style={({ pressed }) => ({ paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name="settings-outline" size={24} color={tema.text} />
    </Pressable>
  );
}
