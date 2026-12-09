import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Image, Platform, Share, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api } from '@/lib/api';

/** Link de pedidos do restaurante, para copiar e colar no WhatsApp e na bio do Instagram. */
export function LinkDePedidos({ token, aprovado }: { token: string | null; aprovado: boolean }) {
  const [dados, setDados] = useState<{ link: string; qrCodePng: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [verQr, setVerQr] = useState(false);

  useEffect(() => {
    if (token)
      api<{ link: string; qrCodePng: string }>('/restaurantes/meu/link', { token })
        .then(setDados)
        .catch(() => {});
  }, [token]);

  if (!dados) return null;

  async function copiar() {
    await Clipboard.setStringAsync(dados!.link);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2500);
  }

  async function compartilhar() {
    const mensagem = `Faça seu pedido pelo nosso cardápio online: ${dados!.link}`;
    if (Platform.OS === 'web') {
      const nav =
        typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: object) => Promise<void> }) : null;
      if (nav?.share) await nav.share({ text: mensagem, url: dados!.link }).catch(() => {});
      else await copiar();
    } else {
      await Share.share({ message: mensagem });
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Seu link de pedidos</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Cole no WhatsApp, na bio do Instagram e onde mais quiser. O cliente abre o cardápio, escolhe entrega ou retirada
        e paga pelo link.
        {aprovado ? '' : ' Ele passa a funcionar quando o cadastro for aprovado.'}
      </ThemedText>
      <ThemedText selectable style={{ fontWeight: 700 }}>
        {dados.link}
      </ThemedText>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Botao titulo={copiado ? 'Link copiado!' : 'Copiar link'} onPress={copiar} />
        </View>
        <View style={{ flex: 1 }}>
          <Botao titulo="Compartilhar" variante="secundario" onPress={compartilhar} />
        </View>
      </View>
      <Botao
        titulo={verQr ? 'Esconder QR Code' : 'Ver QR Code do link'}
        variante="secundario"
        onPress={() => setVerQr(!verQr)}
      />
      {verQr ? (
        <View style={{ alignItems: 'center', gap: Spacing.one }}>
          <Image
            source={{ uri: dados.qrCodePng }}
            style={{ width: 220, height: 220 }}
            accessibilityLabel="QR Code do link de pedidos"
          />
          <ThemedText type="small" themeColor="textSecondary">
            Para imprimir em panfletos, cardápios e na embalagem.
          </ThemedText>
        </View>
      ) : null}
    </Cartao>
  );
}
