import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Configurações: meu perfil, trocar senha e sair do app. */
export default function Configuracoes() {
  const { carregando, usuario, sair } = useExigirLogin('restaurante');

  if (carregando || !usuario) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  async function sairDoApp() {
    // Volta ao início antes de apagar a sessão, para esta tela não mandar para "Entrar".
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
    await sair();
  }

  return (
    <Tela>
      <View style={estilos.lista}>
        <Item
          icone="person-circle-outline"
          titulo="Meu perfil"
          detalhe="Nome, celular e endereço"
          onPress={() => router.push('/configuracoes/perfil')}
        />
        {usuario.mascarado ? null : (
          <Item
            icone="key-outline"
            titulo={usuario.temSenha === false ? 'Criar senha' : 'Trocar senha'}
            detalhe={usuario.temSenha === false ? 'Sua conta ainda não tem senha' : 'Informe a atual e a nova'}
            onPress={() => router.push('/configuracoes/senha')}
          />
        )}
        {usuario.papel === 'cliente' && !usuario.mascarado ? (
          <Item
            icone="trash-outline"
            titulo="Excluir minha conta"
            detalhe="Apaga seus dados pessoais"
            onPress={() => router.push('/configuracoes/excluir-conta')}
          />
        ) : null}
        <Item icone="log-out-outline" titulo="Sair do app" perigo onPress={sairDoApp} />
      </View>
    </Tela>
  );
}

function Item({
  icone,
  titulo,
  detalhe,
  perigo = false,
  onPress,
}: {
  icone: ComponentProps<typeof Ionicons>['name'];
  titulo: string;
  detalhe?: string;
  perigo?: boolean;
  onPress: () => void;
}) {
  const tema = useTheme();
  const cor = perigo ? tema.danger : tema.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [estilos.item, { backgroundColor: tema.backgroundElement, opacity: pressed ? 0.7 : 1 }]}>
      <Ionicons name={icone} size={26} color={perigo ? tema.danger : tema.primary} />
      <View style={{ flex: 1 }}>
        <ThemedText style={{ color: cor, fontWeight: 600 }}>{titulo}</ThemedText>
        {detalhe ? (
          <ThemedText type="small" themeColor="textSecondary">
            {detalhe}
          </ThemedText>
        ) : null}
      </View>
      {perigo ? null : <Ionicons name="chevron-forward" size={20} color={tema.textSecondary} />}
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  lista: { gap: Spacing.two },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 12,
    padding: Spacing.three,
  },
});
