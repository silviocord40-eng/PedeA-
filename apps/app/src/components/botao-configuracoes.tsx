import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useSessao } from '@/lib/sessao';

/**
 * Engrenagem no cabeçalho, para quem está logado: meu perfil, trocar senha e sair.
 * Com `mostrarNome` (link do restaurante para o cliente final), o nome de quem está logado
 * aparece no canto superior direito, ao lado da engrenagem.
 */
export function BotaoConfiguracoes({ mostrarNome = false }: { mostrarNome?: boolean }) {
  const { usuario } = useSessao();
  const tema = useTheme();
  if (!usuario) return null;
  const nome = usuario.nome?.trim();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {mostrarNome && nome ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Logado como ${nome}. Abrir meu perfil`}
          hitSlop={6}
          onPress={() => router.push('/configuracoes/perfil')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            maxWidth: 160,
            opacity: pressed ? 0.6 : 1,
          })}>
          <Ionicons name="person-circle-outline" size={22} color={tema.text} />
          <ThemedText type="smallBold" numberOfLines={1} style={{ flexShrink: 1 }}>
            {nome}
          </ThemedText>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Configurações"
        hitSlop={10}
        onPress={() => router.push('/configuracoes')}
        style={({ pressed }) => ({ paddingHorizontal: 8, opacity: pressed ? 0.6 : 1 })}>
        <Ionicons name="settings-outline" size={24} color={tema.text} />
      </Pressable>
    </View>
  );
}
