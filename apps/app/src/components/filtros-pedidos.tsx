import Ionicons from '@expo/vector-icons/Ionicons';
import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { diaPorExtenso, mesPorExtenso, semanasDoMes, somarDias, somarMeses } from '@/lib/dias';
import { useIntervalo } from '@/lib/use-intervalo';

/** Fundo claro da cor principal, para o filtro escolhido e os avisos. */
const suave = (cor: string) => `${cor}22`;

/** "Ao vivo" com o relógio andando; sem conexão, avisa que está reconectando. */
export function SeloAoVivo({ aoVivo }: { aoVivo: boolean }) {
  const tema = useTheme();
  const [agora, setAgora] = useState(() => new Date());
  useIntervalo(() => setAgora(new Date()), 1000, aoVivo);
  const cor = aoVivo ? tema.success : tema.textSecondary;
  return (
    <View style={[estilos.selo, { backgroundColor: suave(cor) }]}>
      <View style={[estilos.bolinha, { backgroundColor: cor }]} />
      <ThemedText style={[estilos.textoSelo, { color: cor, fontWeight: 700 }]}>
        {aoVivo ? 'Ao vivo' : 'Reconectando…'}
      </ThemedText>
      {aoVivo ? (
        <ThemedText themeColor="textSecondary" style={[estilos.textoSelo, { fontVariant: ['tabular-nums'] }]}>
          {agora.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function BotaoIcone({
  icone,
  rotulo,
  onPress,
  ativo = false,
  carregando = false,
}: {
  icone: ComponentProps<typeof Ionicons>['name'];
  rotulo: string;
  onPress: () => void;
  ativo?: boolean;
  carregando?: boolean;
}) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      disabled={carregando}
      onPress={onPress}
      hitSlop={4}
      style={[
        estilos.botaoIcone,
        { borderColor: ativo ? tema.primary : tema.border, backgroundColor: ativo ? suave(tema.primary) : 'transparent' },
      ]}>
      {carregando ? (
        <ActivityIndicator size="small" color={tema.primary} />
      ) : (
        <Ionicons name={icone} size={20} color={ativo ? tema.primary : tema.text} />
      )}
    </Pressable>
  );
}

/** Filtro numa linha só, que desliza para o lado no celular. */
export function FaixaFiltro<T extends string>({
  rotulo,
  opcoes,
  valor,
  aoEscolher,
}: {
  rotulo: string;
  opcoes: { valor: T; rotulo: string }[];
  valor: T;
  aoEscolher: (v: T) => void;
}) {
  const tema = useTheme();
  const rolagem = useRef<ScrollViewInstance>(null);
  const posicoes = useRef<Partial<Record<T, number>>>({});
  // A opção escolhida fica sempre à vista, mesmo quando é a última da fila.
  useEffect(() => {
    const x = posicoes.current[valor];
    if (x !== undefined) rolagem.current?.scrollTo({ x: Math.max(0, x - Spacing.six), animated: true });
  }, [valor]);
  return (
    <ScrollView
      ref={rolagem}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={estilos.faixa}
      contentContainerStyle={estilos.conteudoFaixa}
      accessibilityRole="radiogroup"
      accessibilityLabel={rotulo}>
      {opcoes.map((o) => {
        const ativa = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ checked: ativa }}
            onPress={() => aoEscolher(o.valor)}
            onLayout={(e) => {
              posicoes.current[o.valor] = e.nativeEvent.layout.x;
            }}
            style={[
              estilos.opcao,
              {
                borderColor: ativa ? tema.primary : tema.border,
                backgroundColor: ativa ? suave(tema.primary) : 'transparent',
              },
            ]}>
            <ThemedText type="small" style={ativa ? { color: tema.primary, fontWeight: 700 } : undefined}>
              {o.rotulo}
            </ThemedText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** Filtro de data: mostra o dia escolhido e, ao tocar, abre Hoje, Ontem e o calendário, sem dias futuros. */
export function FiltroDia({ dia, hoje, aoEscolher }: { dia: string; hoje: string; aoEscolher: (dia: string) => void }) {
  const tema = useTheme();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(dia.slice(0, 7));
  const ontem = somarDias(hoje, -1);

  function escolher(d: string) {
    aoEscolher(d);
    setAberto(false);
  }

  return (
    <View style={[estilos.dia, { borderColor: aberto || dia !== hoje ? tema.primary : tema.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Filtrar por data"
        accessibilityState={{ expanded: aberto }}
        onPress={() => {
          setMes(dia.slice(0, 7));
          setAberto(!aberto);
        }}
        style={estilos.linhaDia}>
        <Ionicons name="calendar-outline" size={20} color={tema.primary} />
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {dia === hoje ? 'Hoje · ' : dia === ontem ? 'Ontem · ' : ''}
          {diaPorExtenso(dia, hoje)}
        </ThemedText>
        <Ionicons name={aberto ? 'chevron-up' : 'chevron-down'} size={18} color={tema.textSecondary} />
      </Pressable>

      {aberto ? (
        <View style={estilos.calendario}>
          <Pilulas
            opcoes={[
              { valor: hoje, rotulo: 'Hoje' },
              { valor: ontem, rotulo: 'Ontem' },
            ]}
            valor={dia}
            aoEscolher={escolher}
          />
          <View style={estilos.linha}>
            <BotaoIcone icone="chevron-back" rotulo="Mês anterior" onPress={() => setMes(somarMeses(mes, -1))} />
            <ThemedText type="smallBold" style={{ flex: 1, textAlign: 'center' }}>
              {mesPorExtenso(mes)}
            </ThemedText>
            {mes < hoje.slice(0, 7) ? (
              <BotaoIcone icone="chevron-forward" rotulo="Próximo mês" onPress={() => setMes(somarMeses(mes, 1))} />
            ) : (
              <View style={{ width: 40 }} />
            )}
          </View>
          <View style={estilos.linha}>
            {SEMANA.map((s, i) => (
              <ThemedText key={i} type="small" themeColor="textSecondary" style={estilos.casa}>
                {s}
              </ThemedText>
            ))}
          </View>
          {semanasDoMes(mes).map((semana, i) => (
            <View key={i} style={estilos.linha}>
              {semana.map((d, n) =>
                d ? (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={diaPorExtenso(d, hoje)}
                    accessibilityState={{ selected: d === dia, disabled: d > hoje }}
                    disabled={d > hoje}
                    onPress={() => escolher(d)}
                    style={[
                      estilos.casa,
                      estilos.casaDia,
                      { backgroundColor: d === dia ? tema.primary : 'transparent', opacity: d > hoje ? 0.3 : 1 },
                    ]}>
                    <ThemedText type="smallBold" style={{ color: d === dia ? tema.onPrimary : tema.text }}>
                      {Number(d.slice(8))}
                    </ThemedText>
                  </Pressable>
                ) : (
                  <View key={n} style={estilos.casa} />
                ),
              )}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  selo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderRadius: 999,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  textoSelo: { fontSize: 12, lineHeight: 16 },
  bolinha: { width: 8, height: 8, borderRadius: 4 },
  botaoIcone: {
    width: 40,
    height: 40,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Vai até a borda da tela, para dar a entender que desliza.
  faixa: { flexGrow: 0, marginHorizontal: -Spacing.four },
  conteudoFaixa: { gap: Spacing.two, paddingHorizontal: Spacing.four },
  opcao: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  dia: { borderWidth: 1, borderRadius: 12 },
  linhaDia: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.three },
  calendario: { gap: Spacing.two, padding: Spacing.three, paddingTop: 0 },
  linha: { flexDirection: 'row', alignItems: 'center' },
  casa: { flex: 1, textAlign: 'center' },
  casaDia: { height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
