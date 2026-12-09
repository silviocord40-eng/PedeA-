import { Pressable, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Campo } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { DIAS_SEMANA, type Horario } from '@/lib/api';

export type Periodo = { abre: string; fecha: string };
export type Semana = Periodo[][];

/** Segunda a domingo, na ordem que o dono pensa a semana. */
const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export const semanaDe = (horarios: Horario[]): Semana =>
  DIAS_SEMANA.map((_, d) => horarios.filter((h) => h.dia === d).map(({ abre, fecha }) => ({ abre, fecha })));

export const horariosDe = (semana: Semana): Horario[] =>
  semana.flatMap((periodos, dia) => periodos.map((p) => ({ dia, ...p })));

export const semanaValida = (semana: Semana) =>
  semana.every((ps) => ps.every((p) => HORA.test(p.abre) && HORA.test(p.fecha) && p.abre !== p.fecha));

/** "1130" → "11:30" enquanto o dono digita. */
function mascaraHora(texto: string) {
  const d = texto.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** Dias e horário de atendimento: liga o dia e informa até dois períodos (ex.: almoço e jantar). */
export function EditorHorarios({ semana, aoMudar }: { semana: Semana; aoMudar: (s: Semana) => void }) {
  const tema = useTheme();
  const mudarDia = (dia: number, periodos: Periodo[]) => aoMudar(semana.map((p, d) => (d === dia ? periodos : p)));

  function repetirParaTodos(dia: number) {
    aoMudar(semana.map((p) => (p.length ? semana[dia]!.map((x) => ({ ...x })) : p)));
  }

  return (
    <View style={{ gap: Spacing.three }}>
      {ORDEM.map((dia) => {
        const periodos = semana[dia]!;
        const aberto = periodos.length > 0;
        return (
          <View key={dia} style={{ gap: Spacing.one }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
              <ThemedText type="smallBold" style={{ flex: 1 }}>
                {DIAS_SEMANA[dia]}
                {aberto ? '' : ' · fechado'}
              </ThemedText>
              <Switch
                accessibilityLabel={`Abre ${DIAS_SEMANA[dia]}`}
                value={aberto}
                onValueChange={(v) => mudarDia(dia, v ? [{ abre: '11:00', fecha: '22:00' }] : [])}
                trackColor={{ true: tema.primary, false: tema.border }}
                thumbColor="#ffffff"
              />
            </View>
            {periodos.map((p, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <Campo
                    rotulo={i === 0 ? 'Abre' : 'Abre de novo'}
                    placeholder="11:00"
                    keyboardType="number-pad"
                    value={p.abre}
                    onChangeText={(t) =>
                      mudarDia(
                        dia,
                        periodos.map((x, j) => (j === i ? { ...x, abre: mascaraHora(t) } : x)),
                      )
                    }
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Campo
                    rotulo="Fecha"
                    placeholder="22:00"
                    keyboardType="number-pad"
                    value={p.fecha}
                    onChangeText={(t) =>
                      mudarDia(
                        dia,
                        periodos.map((x, j) => (j === i ? { ...x, fecha: mascaraHora(t) } : x)),
                      )
                    }
                  />
                </View>
              </View>
            ))}
            {aberto ? (
              <View style={{ flexDirection: 'row', gap: Spacing.three, flexWrap: 'wrap' }}>
                {periodos.length < 2 ? (
                  <Link
                    texto="+ Outro horário no dia"
                    onPress={() => mudarDia(dia, [...periodos, { abre: '18:00', fecha: '23:00' }])}
                  />
                ) : (
                  <Link texto="Tirar o segundo horário" onPress={() => mudarDia(dia, periodos.slice(0, 1))} />
                )}
                <Link texto="Usar este horário nos outros dias abertos" onPress={() => repetirParaTodos(dia)} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Link({ texto, onPress }: { texto: string; onPress: () => void }) {
  const tema = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress}>
      <ThemedText type="small" style={{ color: tema.primary }}>
        {texto}
      </ThemedText>
    </Pressable>
  );
}
