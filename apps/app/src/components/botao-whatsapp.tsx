import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { Linking, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';
import { linkWhatsAppPedeAi } from '@/lib/suporte';

const VERDE_WHATSAPP = '#25D366';
/** Telas com barra fixa embaixo (carrinho do cardápio): o botão sobe para não cobri-la. */
const COM_RODAPE = ['/r/', '/loja/', '/mesa/'];

/** Botão fixo, no canto da tela, para falar com a equipe do PedeAí pelo WhatsApp. */
export function BotaoWhatsApp() {
  const pathname = usePathname();
  const margens = useSafeAreaInsets();
  const link = linkWhatsAppPedeAi();
  if (!link) return null;
  const sobe = COM_RODAPE.some((p) => pathname.startsWith(p)) ? 88 : 0;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Falar com a equipe do PedeAí pelo WhatsApp"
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
