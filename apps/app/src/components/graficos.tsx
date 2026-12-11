import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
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

/** Cores das fatias, em ordem fixa (claro / escuro). A 8ª em diante vira "Outras" em cinza. */
const CORES_FATIAS = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
} as const;
const COR_OUTRAS = { light: '#9ca3af', dark: '#6b7280' } as const;

export interface Fatia extends Barra {
  /** Posição fixa da cor (0 = primeira). Sem ela, usa a ordem da lista. */
  cor?: number;
}

/**
 * Gráfico de círculo (rosca) com a legenda ao lado: cor, nome, valor e porcentagem.
 * Com mais de 7 fatias, as menores se juntam em "Outras".
 */
export function Pizza({
  fatias,
  titulo,
  total,
  rotuloOutras = 'Outras',
  detalheOutras = (n) => `${n} ${n === 1 ? 'item' : 'itens'}`,
}: {
  fatias: Fatia[];
  titulo: string;
  /** Texto no meio do círculo, ex.: "R$ 1.234,00". */
  total: string;
  rotuloOutras?: string;
  /** Texto da fatia "Outras", a partir de quantas ficaram juntas e da soma delas. */
  detalheOutras?: (quantas: number, valor: number) => string;
}) {
  const modo = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [ativa, setAtiva] = useState<string | null>(null);

  const comValor = fatias.filter((f) => f.valor > 0);
  const lista: (Fatia & { corHex: string })[] = comValor.slice(0, 7).map((f, i) => ({
    ...f,
    corHex: CORES_FATIAS[modo][(f.cor ?? i) % 7]!,
  }));
  const resto = comValor.slice(7);
  if (resto.length) {
    lista.push({
      chave: '__outras',
      rotulo: rotuloOutras,
      valor: resto.reduce((t, f) => t + f.valor, 0),
      detalhe: detalheOutras(
        resto.length,
        resto.reduce((t, f) => t + f.valor, 0),
      ),
      corHex: COR_OUTRAS[modo],
    });
  }
  const soma = lista.reduce((t, f) => t + f.valor, 0);

  const tamanho = 160;
  const espessura = 26;
  const raio = (tamanho - espessura) / 2;
  const volta = 2 * Math.PI * raio;
  // Espaço de 2px entre as fatias (só quando há mais de uma).
  const vao = lista.length > 1 ? 2 : 0;
  const inicios = lista.map((_, i) => lista.slice(0, i).reduce((t, f) => t + (f.valor / soma) * volta, 0));
  const selecionada = lista.find((f) => f.chave === ativa);
  const pct = (v: number) => `${String(Math.round((v / soma) * 1000) / 10).replace('.', ',')}%`;

  if (soma === 0) {
    return (
      <ThemedText type="small" themeColor="textSecondary">
        Nenhuma venda no período.
      </ThemedText>
    );
  }

  return (
    <View accessibilityLabel={titulo} style={estilos.pizza}>
      <View style={{ width: tamanho, height: tamanho }}>
        <Svg width={tamanho} height={tamanho} viewBox={`0 0 ${tamanho} ${tamanho}`}>
          {/* Gira -90° para começar no topo (12h) e seguir no sentido horário. */}
          <G transform={`rotate(-90 ${tamanho / 2} ${tamanho / 2})`}>
            {lista.map((f, i) => {
              const comprimento = (f.valor / soma) * volta;
              const inicio = inicios[i]!;
              const destaque = ativa === null || ativa === f.chave;
              return (
                <Circle
                  key={f.chave}
                  cx={tamanho / 2}
                  cy={tamanho / 2}
                  r={raio}
                  fill="none"
                  stroke={f.corHex}
                  strokeWidth={espessura}
                  strokeOpacity={destaque ? 1 : 0.35}
                  strokeDasharray={`${Math.max(0.5, comprimento - vao)} ${volta}`}
                  strokeDashoffset={-inicio}
                  onPress={() => setAtiva(ativa === f.chave ? null : f.chave)}
                />
              );
            })}
          </G>
        </Svg>
        <View style={estilos.centro} pointerEvents="none">
          <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 11, lineHeight: 14 }}>
            {selecionada ? selecionada.rotulo : 'Total'}
          </ThemedText>
          <ThemedText type="smallBold" numberOfLines={1}>
            {selecionada ? pct(selecionada.valor) : total}
          </ThemedText>
        </View>
      </View>
      <View style={estilos.legenda}>
        {lista.map((f) => (
          <Pressable
            key={f.chave}
            accessibilityRole="button"
            accessibilityLabel={`${f.rotulo}: ${f.detalhe}, ${pct(f.valor)}`}
            onPress={() => setAtiva(ativa === f.chave ? null : f.chave)}
            onHoverIn={() => setAtiva(f.chave)}
            onHoverOut={() => setAtiva(null)}
            style={[estilos.itemLegenda, { opacity: ativa === null || ativa === f.chave ? 1 : 0.5 }]}>
            <View style={[estilos.amostra, { backgroundColor: f.corHex }]} />
            <View style={{ flex: 1 }}>
              <ThemedText type="small" numberOfLines={1}>
                {f.rotulo} · {pct(f.valor)}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 12, lineHeight: 16 }}>
                {f.detalhe}
              </ThemedText>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  pizza: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.three },
  centro: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30 },
  legenda: { flex: 1, minWidth: 180, gap: Spacing.two },
  itemLegenda: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  amostra: { width: 12, height: 12, borderRadius: 3 },
  linhaBarras: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  alvo: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  grade: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed', opacity: 0.6 },
  rotuloX: { fontSize: 10, lineHeight: 14, flexShrink: 0 },
});
