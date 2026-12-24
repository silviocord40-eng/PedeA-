import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { Linking, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { useSessao } from '@/lib/sessao';
import { useDestinoWhatsApp } from '@/lib/whatsapp';

const VERDE_WHATSAPP = '#25D366';
/** Telas com barra fixa embaixo (carrinho do cardápio): o botão sobe para não cobri-la. */
const COM_RODAPE = ['/r/', '/loja/', '/mesa/'];

/**
 * Botão fixo, no canto da tela, para falar pelo WhatsApp com a loja aberta ou com a equipe do PedeAí.
 * Para quem está logado, a conversa com o PedeAí fica no cabeçalho (botao-configuracoes.tsx): assim o botão não
 * cobre os botões do painel.
 */
export function BotaoWhatsApp() {
  const pathname = usePathname();
  const margens = useSafeAreaInsets();
  const { link, rotulo, daLoja } = useDestinoWhatsApp();
  const { usuario } = useSessao();
  if (!link || (usuario && !daLoja)) return null;
  const sobe = COM_RODAPE.some((p) => pathname.startsWith(p)) ? 88 : 0;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={rotulo}
      onPress={() => Linking.openURL(link)}
      style={({ pressed }) => [
        estilos.botao,
        { bottom: margens.bottom + Spacing.three + sobe, right: margens.right + Spacing.three },
        { opacity: pressed ? 0.85 : 1 },
      ]}>
      <Ionicons name="logo-whatsapp" size={32} color="#ffffff" />
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  botao: {
    position: 'absolute',
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: VERDE_WHATSAPP,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)',
  },
});
