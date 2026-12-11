import Ionicons from '@expo/vector-icons/Ionicons';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { linkWhatsApp } from '@/lib/whatsapp';

const VERDE_WHATSAPP = '#25D366';

/**
 * "Falar com o restaurante": abre uma conversa no WhatsApp da loja, com uma mensagem já escrita.
 * Usa o WhatsApp da loja (Minha loja) ou, sem ele, o celular do cadastro da loja.
 */
export function FalarComRestaurante({
  nome,
  whatsapp,
  mensagem,
  logoUrl,
}: {
  nome: string;
  /** Logo do restaurante, ao lado do ícone do WhatsApp. */
  logoUrl?: string | null;
  whatsapp?: string | null;
  mensagem?: string;
}) {
  const link = whatsapp ? linkWhatsApp(whatsapp, mensagem ?? `Olá, ${nome}! Vim pelo cardápio do PedeAí.`) : null;
  if (!link) return null;

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Falar com ${nome} pelo WhatsApp`}
      onPress={() => Linking.openURL(link)}
      style={({ pressed }) => [estilos.botao, { opacity: pressed ? 0.85 : 1 }]}>
      {logoUrl ? (
        <View style={estilos.logo}>
          <Miniatura url={logoUrl} tamanho={28} redonda />
        </View>
      ) : null}
      <Ionicons name="logo-whatsapp" size={22} color="#ffffff" />
      <ThemedText style={estilos.texto}>Falar com o restaurante</ThemedText>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  botao: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 14,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: VERDE_WHATSAPP,
  },
  texto: { color: '#ffffff', fontWeight: 700 },
  logo: { borderRadius: 14, borderWidth: 2, borderColor: '#ffffff', overflow: 'hidden', backgroundColor: '#ffffff' },
});
