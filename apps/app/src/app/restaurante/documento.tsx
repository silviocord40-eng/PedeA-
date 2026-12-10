import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, API_URL, ErroApi } from '@/lib/api';
import { useExigirLogin } from '@/lib/use-exigir-login';

/**
 * Mostra na tela um documento da Documentação (PDF, foto ou texto).
 * Fotos aparecem aqui mesmo. PDF e texto: na web abrem nesta tela; no celular, no navegador do app.
 */
export default function DocumentoTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const { id, nome, tipo } = useLocalSearchParams<{ id: string; nome?: string; tipo?: string }>();
  const [url, setUrl] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const foto = !!tipo?.startsWith('image/');
  const noNavegador = !foto && Platform.OS !== 'web';

  const abrir = useCallback(async () => {
    if (!token || !id) return;
    setErro(null);
    try {
      const r = await api<{ url: string }>(`/restaurantes/meu/documentos/${id}/link`, {
        metodo: 'POST',
        token,
        corpo: { ver: true },
      });
      const endereco = `${API_URL}${r.url}`;
      setUrl(endereco);
      if (noNavegador) await WebBrowser.openBrowserAsync(endereco);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível abrir o documento. Tente de novo.');
    }
  }, [token, id, noNavegador]);

  useEffect(() => {
    abrir();
  }, [abrir]);

  return (
    <View style={{ flex: 1, backgroundColor: tema.background }}>
      <Stack.Screen options={{ title: nome || 'Documento' }} />
      {erro ? (
        <View style={{ padding: Spacing.four, gap: Spacing.three }}>
          <Erro mensagem={erro} />
          <Botao titulo="Tentar de novo" onPress={abrir} />
          <Botao titulo="Voltar" variante="secundario" onPress={() => router.back()} />
        </View>
      ) : !url ? (
        <ActivityIndicator style={{ marginTop: Spacing.five }} />
      ) : foto ? (
        <Image
          source={{ uri: url }}
          contentFit="contain"
          accessibilityLabel={nome}
          style={{ flex: 1, backgroundColor: tema.backgroundElement }}
        />
      ) : Platform.OS === 'web' ? (
        <iframe title={nome || 'Documento'} src={url} style={{ flex: 1, border: 0, width: '100%', height: '100%' }} />
      ) : (
        <View style={{ padding: Spacing.four, gap: Spacing.three }}>
          <ThemedText themeColor="textSecondary">O documento foi aberto no navegador.</ThemedText>
          <Botao titulo="Abrir de novo" onPress={abrir} />
          <Botao titulo="Voltar" variante="secundario" onPress={() => router.back()} />
        </View>
      )}
    </View>
  );
}
