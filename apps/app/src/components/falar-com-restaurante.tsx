import Ionicons from '@expo/vector-icons/Ionicons';
import { Linking, Pressable, StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { linkWhatsApp } from '@/lib/whatsapp';

const VERDE_WHATSAPP = '#25D366';

/**
 * "Falar com o restaurante": abre uma conversa no WhatsApp da loja, com uma mensagem já escrita.
 * Só aparece quando a loja cadastrou o WhatsApp (Minha loja); sem ele, não há com quem falar.
 */
export function FalarComRestaurante({
  nome,
  whatsapp,
  mensagem,
}: {
  nome: string;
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
});
