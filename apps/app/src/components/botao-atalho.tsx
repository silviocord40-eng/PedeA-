import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAtalho } from '@/lib/atalho';

/** "Salvar atalho no celular": o cliente volta ao cardápio com um toque, pela tela inicial. */
export function BotaoAtalho({ slug, nome }: { slug: string; nome: string }) {
  const { modo, instalar } = useAtalho(slug, nome);
  const [ajuda, setAjuda] = useState(false);
  if (!modo) return null;

  async function tocar() {
    if (modo === 'instalar') await instalar();
    else setAjuda(!ajuda);
  }

  return (
    <View style={{ gap: Spacing.two }}>
      <Botao titulo="📲 Salvar atalho no celular" variante="secundario" onPress={tocar} />
      {ajuda ? (
        <Cartao>
          {modo === 'iphone' ? (
            <>
              <ThemedText type="smallBold">Para salvar no iPhone</ThemedText>
              <ThemedText type="small">
                1. Toque em Compartilhar (o quadrado com a seta para cima ⬆️), na barra do Safari.
              </ThemedText>
              <ThemedText type="small">2. Role e toque em &quot;Adicionar à Tela de Início&quot;.</ThemedText>
              <ThemedText type="small">3. Toque em Adicionar. O ícone de {nome} aparece na sua tela.</ThemedText>
            </>
          ) : modo === 'abrir-no-navegador' ? (
            <>
              <ThemedText type="smallBold">Abra no navegador do celular</ThemedText>
              <ThemedText type="small">
                Toque nos três pontinhos (⋯) no canto da tela e escolha &quot;Abrir no navegador&quot;. Lá aparece a
                opção de salvar o atalho.
              </ThemedText>
            </>
          ) : (
            <>
              <ThemedText type="smallBold">Para salvar o atalho</ThemedText>
              <ThemedText type="small">1. Toque nos três pontinhos (⋮) no canto de cima do navegador.</ThemedText>
              <ThemedText type="small">
                2. Escolha &quot;Adicionar à tela inicial&quot; ou &quot;Instalar app&quot;.
              </ThemedText>
            </>
          )}
        </Cartao>
      ) : null}
    </View>
  );
}
