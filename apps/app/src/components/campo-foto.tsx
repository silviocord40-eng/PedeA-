import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, urlDaImagem } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

/** Lado maior da foto depois de reduzida: boa no celular e leve para enviar (~100–300 KB). */
const LADO_MAXIMO = 1000;

/**
 * Campo para escolher uma foto da galeria. A foto é reduzida no próprio aparelho,
 * enviada para a API e o campo devolve o endereço dela (/imagens/<id>).
 */
export function CampoFoto({
  rotulo,
  valor,
  aoMudar,
  formato = 'quadrado',
  dica,
}: {
  rotulo: string;
  valor: string | null;
  aoMudar: (url: string | null) => void;
  /** quadrado: logomarca, produto, entregador. largo: foto do restaurante (capa). */
  formato?: 'quadrado' | 'largo';
  dica?: string;
}) {
  const tema = useTheme();
  const { token } = useSessao();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const largo = formato === 'largo';

  async function escolher() {
    setErro(null);
    const escolha = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: largo ? [16, 9] : [1, 1],
      quality: 1,
    });
    if (escolha.canceled || !escolha.assets[0]) return;
    const foto = escolha.assets[0];
    setEnviando(true);
    try {
      const deitada = foto.width >= foto.height;
      const maior = Math.max(foto.width, foto.height);
      const contexto = ImageManipulator.manipulate(foto.uri);
      if (maior > LADO_MAXIMO) contexto.resize(deitada ? { width: LADO_MAXIMO } : { height: LADO_MAXIMO });
      const imagem = await contexto.renderAsync();
      const reduzida = await imagem.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
      if (!reduzida.base64) throw new Error('sem base64');
      const { url } = await api<{ url: string }>('/imagens', {
        metodo: 'POST',
        corpo: { dataUrl: `data:image/jpeg;base64,${reduzida.base64}` },
        token,
      });
      aoMudar(url);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível usar esta foto. Tente outra.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="smallBold">{rotulo}</ThemedText>
      <View style={[estilos.linha, largo && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={valor ? `Trocar ${rotulo.toLowerCase()}` : `Escolher ${rotulo.toLowerCase()}`}
          onPress={escolher}
          disabled={enviando}
          style={[
            largo ? estilos.largo : estilos.quadrado,
            { borderColor: tema.border, backgroundColor: tema.backgroundElement },
          ]}>
          {valor ? (
            <Image source={{ uri: urlDaImagem(valor) }} style={StyleSheet.absoluteFill} contentFit="cover" />
          ) : (
            <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
              {largo ? 'Toque para escolher a foto' : 'Sem foto'}
            </ThemedText>
          )}
          {enviando ? (
            <View style={[StyleSheet.absoluteFill, estilos.carregando]}>
              <ActivityIndicator color="#ffffff" />
            </View>
          ) : null}
        </Pressable>
        <View style={[estilos.acoes, largo && { flexDirection: 'row' }]}>
          <Pressable accessibilityRole="button" onPress={escolher} disabled={enviando} hitSlop={8}>
            <ThemedText type="smallBold" style={{ color: tema.primary }}>
              {enviando ? 'Enviando…' : valor ? 'Trocar foto' : 'Escolher foto'}
            </ThemedText>
          </Pressable>
          {valor && !enviando ? (
            <Pressable accessibilityRole="button" onPress={() => aoMudar(null)} hitSlop={8}>
              <ThemedText type="small" themeColor="textSecondary">
                Remover
              </ThemedText>
            </Pressable>
          ) : null}
        </View>
      </View>
      {dica ? (
        <ThemedText type="small" themeColor="textSecondary">
          {dica}
        </ThemedText>
      ) : null}
      <Erro mensagem={erro} />
    </View>
  );
}

/** Foto redonda/quadrada pequena para listas (logomarca, entregador, produto). */
export function Miniatura({
  url,
  tamanho = 48,
  redonda = false,
  rotulo,
}: {
  url: string | null | undefined;
  tamanho?: number;
  redonda?: boolean;
  /** Mostra a inicial quando não há foto. */
  rotulo?: string;
}) {
  const tema = useTheme();
  const raio = redonda ? tamanho / 2 : 10;
  if (!url && !rotulo) return null;
  return (
    <View
      style={{
        width: tamanho,
        height: tamanho,
        borderRadius: raio,
        overflow: 'hidden',
        backgroundColor: tema.backgroundSelected,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      {url ? (
        <Image
          source={{ uri: urlDaImagem(url) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          accessible={false}
        />
      ) : (
        <ThemedText type="smallBold" themeColor="textSecondary">
          {rotulo?.trim().charAt(0).toUpperCase()}
        </ThemedText>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  quadrado: {
    width: 96,
    height: 96,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  largo: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  carregando: { backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
  acoes: { gap: Spacing.two },
});
