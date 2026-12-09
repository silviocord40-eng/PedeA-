import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { urlDaImagem, type Loja } from '@/lib/api';

/** Topo da página da loja: foto do restaurante, logomarca e nome. */
export function CabecalhoLoja({ restaurante, children }: { restaurante: Loja; children?: ReactNode }) {
  return (
    <View style={{ gap: Spacing.two }}>
      {restaurante.fotoUrl ? (
        <Image
          source={{ uri: urlDaImagem(restaurante.fotoUrl) }}
          style={estilos.capa}
          contentFit="cover"
          accessibilityLabel={`Foto do restaurante ${restaurante.nome}`}
        />
      ) : null}
      <View style={estilos.linha}>
        {restaurante.logoUrl ? <Miniatura url={restaurante.logoUrl} tamanho={56} /> : null}
        <View style={{ flex: 1, gap: Spacing.half }}>
          <ThemedText type="subtitle">{restaurante.nome}</ThemedText>
          {children}
        </View>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  capa: { width: '100%', aspectRatio: 16 / 9, borderRadius: 16 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
