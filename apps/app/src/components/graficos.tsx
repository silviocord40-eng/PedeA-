import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Gráficos simples feitos com Views, iguais no celular e na web.
 * Uma série só, numa cor (a do tema); grade e eixos discretos.
 * Tocar (ou passar o mouse) numa barra mostra o valor dela.
 */

export interface Barra {
  chave: string;
  rotulo: string;
  valor: number;
  /** Texto do valor ao tocar, ex.: "R$ 120,00 · 4 pedidos". */
  detalhe: string;
}

export function BarrasVerticais({
  barras,
  formatarEixo,
  altura = 160,
  rotulosMax = 8,
  titulo,
}: {
  barras: Barra[];
  formatarEixo: (v: number) => string;
  altura?: number;
  /** Com mais barras que isso, o eixo X mostra só o início, o meio e o fim. */
  rotulosMax?: number;
  titulo: string;
}) {
  const tema = useTheme();
  const [ativa, setAtiva] = useState<string | null>(null);
  const max = Math.max(0, ...barras.map((b) => b.valor));
  const selecionada = barras.find((b) => b.chave === ativa);

  return (
    <View accessibilityLabel={titulo} style={{ gap: Spacing.one }}>
      <ThemedText type="small" themeColor="textSecondary" style={{ minHeight: 20 }}>
        {selecionada
          ? `${selecionada.rotulo}: ${selecionada.detalhe}`
          : `Máximo: ${formatarEixo(max)} · toque numa barra`}
      </ThemedText>
      <View style={{ height: altura, borderBottomWidth: 1, borderColor: tema.border }}>
        {/* Linha de grade no meio, bem discreta */}
        <View style={[estilos.grade, { top: altura / 2, borderColor: tema.border }]} />
        <View style={[estilos.linhaBarras, { height: altura }]}>
          {barras.map((b) => {
            const h = max > 0 ? Math.max(b.valor > 0 ? 2 : 0, (b.valor / max) * (altura - 4)) : 0;
            const destaque = ativa === null || ativa === b.chave;
            return (
              <Pressable
                key={b.chave}
                accessibilityRole="button"
                accessibilityLabel={`${b.rotulo}: ${b.detalhe}`}
                onPress={() => setAtiva(b.chave)}
                onHoverIn={() => setAtiva(b.chave)}
                onHoverOut={() => setAtiva(null)}
                style={estilos.alvo}>
                <View
                  style={{
                    height: h,
                    backgroundColor: tema.primary,
                    opacity: destaque ? 1 : 0.35,
                    borderTopLeftRadius: 4,
                    borderTopRightRadius: 4,
                  }}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {(barras.length <= rotulosMax
          ? barras
          : [barras[0]!, barras[Math.floor((barras.length - 1) / 2)]!, barras[barras.length - 1]!]
        ).map((b) => (
          <ThemedText key={b.chave} numberOfLines={1} style={[estilos.rotuloX, { color: tema.textSecondary }]}>
            {b.rotulo}
          </ThemedText>
        ))}
      </View>
    </View>
  );
}

/** Ranking em barras horizontais, com o valor escrito ao lado de cada barra. */
export function BarrasHorizontais({ barras, titulo }: { barras: Barra[]; titulo: string }) {
  const tema = useTheme();
  const max = Math.max(0, ...barras.map((b) => b.valor));
  return (
    <View accessibilityLabel={titulo} style={{ gap: Spacing.two }}>
      {barras.map((b) => (
        <View key={b.chave} style={{ gap: 2 }} accessible accessibilityLabel={`${b.rotulo}: ${b.detalhe}`}>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <ThemedText type="small" numberOfLines={1} style={{ flex: 1 }}>
              {b.rotulo}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {b.detalhe}
            </ThemedText>
          </View>
          <View style={{ height: 10, borderRadius: 4, backgroundColor: tema.backgroundSelected }}>
            <View
              style={{
                height: 10,
                width: `${max > 0 && b.valor > 0 ? Math.max(1, (b.valor / max) * 100) : 0}%`,
                borderRadius: 4,
                backgroundColor: tema.primary,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  linhaBarras: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  alvo: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  grade: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed', opacity: 0.6 },
  rotuloX: { fontSize: 10, lineHeight: 14, flexShrink: 0 },
});
