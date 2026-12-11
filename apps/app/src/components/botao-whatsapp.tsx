import Ionicons from '@expo/vector-icons/Ionicons';
import { usePathname } from 'expo-router';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Miniatura } from '@/components/campo-foto';
import { Spacing } from '@/constants/theme';
import { useDestinoWhatsApp } from '@/lib/whatsapp';

const VERDE_WHATSAPP = '#25D366';
/** Telas com barra fixa embaixo (carrinho do cardápio): o botão sobe para não cobri-la. */
const COM_RODAPE = ['/r/', '/loja/', '/mesa/'];

/** Botão fixo, no canto da tela, para falar pelo WhatsApp com a loja aberta ou com a equipe do PedeAí. */
export function BotaoWhatsApp() {
  const pathname = usePathname();
  const margens = useSafeAreaInsets();
  const { link, rotulo, logoUrl } = useDestinoWhatsApp();
  if (!link) return null;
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
      {logoUrl ? (
        <>
          {/* Na página da loja, o botão mostra a logo do restaurante, com o selo do WhatsApp. */}
          <View style={estilos.logo}>
            <Miniatura url={logoUrl} tamanho={52} redonda />
          </View>
          <View style={estilos.selo}>
            <Ionicons name="logo-whatsapp" size={16} color="#ffffff" />
          </View>
        </>
      ) : (
        <Ionicons name="logo-whatsapp" size={32} color="#ffffff" />
      )}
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
  logo: { borderRadius: 26, overflow: 'hidden', backgroundColor: '#ffffff' },
  selo: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: VERDE_WHATSAPP,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
