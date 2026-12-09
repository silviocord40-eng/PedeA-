import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { urlDaImagem, type Loja } from '@/lib/api';

/** Topo da página da loja: foto da fachada, logomarca no canto superior e o nome. */
export function CabecalhoLoja({ restaurante, children }: { restaurante: Loja; children?: ReactNode }) {
  const tema = useTheme();
  const logo = restaurante.logoUrl ? (
    <View style={[estilos.logo, { borderColor: tema.background, backgroundColor: tema.background }]}>
      <Image
        source={{ uri: urlDaImagem(restaurante.logoUrl) }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        accessibilityLabel={`Logomarca de ${restaurante.nome}`}
      />
    </View>
  ) : null;
  return (
    <View style={{ gap: Spacing.two }}>
      {restaurante.fotoUrl ? (
        <View>
          <Image
            source={{ uri: urlDaImagem(restaurante.fotoUrl) }}
            style={estilos.capa}
            contentFit="cover"
            accessibilityLabel={`Fachada do restaurante ${restaurante.nome}`}
          />
          {logo ? <View style={estilos.logoNoCanto}>{logo}</View> : null}
        </View>
      ) : (
        logo
      )}
      <View style={{ gap: Spacing.half }}>
        <ThemedText type="subtitle">{restaurante.nome}</ThemedText>
        {children}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  capa: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16 },
  logoNoCanto: { position: 'absolute', top: Spacing.three, left: Spacing.three },
  logo: { width: 76, height: 76, borderRadius: 38, borderWidth: 3, overflow: 'hidden' },
});
