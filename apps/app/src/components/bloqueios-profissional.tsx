import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Erro, Marcadores, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Bloqueio, DIAS_SEMANA, ErroApi, type Funcionario } from '@/lib/api';
import { lerData, mascaraData, mascaraHora, quando } from '@/lib/formatar';

type Tipo = 'pontual' | 'recorrente';

const TIPOS: { valor: Tipo; rotulo: string }[] = [
  { valor: 'pontual', rotulo: 'Pontual' },
  { valor: 'recorrente', rotulo: 'Toda semana' },
];
/** Segunda a domingo. */
const DIAS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ valor: String(d), rotulo: DIAS_SEMANA[d]! }));
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Dia de hoje em Brasília: DD/MM/AAAA. */
const hoje = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
/** Instante de um dia (AAAA-MM-DD) e hora no horário de Brasília, que não tem horário de verão. */
const instante = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);
const DIA_MS = 24 * 60 * 60 * 1000;

function descrever(b: Bloqueio): string {
  if (b.inicio && b.fim) {
    const [inicio, fim] = [quando(b.inicio), quando(b.fim)];
    // Dias inteiros: mostra só os dias (o fim guardado é a meia-noite do dia seguinte).
    if (inicio.endsWith('00:00') && fim.endsWith('00:00')) {
      const de = inicio.slice(0, 5);
      const ate = quando(new Date(new Date(b.fim).getTime() - DIA_MS).toISOString()).slice(0, 5);
      return de === ate ? `${de}, o dia todo` : `De ${de} a ${ate}, o dia todo`;
    }
    return `De ${inicio} até ${fim}`;
  }
  const dia = DIAS_SEMANA[b.dia!];
  if (b.de === b.ate) return `${dia}, o dia todo`;
  return `${dia}, das ${b.de} às ${b.ate}${b.ate! < b.de! ? ' do dia seguinte' : ''}`;
}

/**
 * Horários em que o profissional não está disponível, como no Agendar: pontuais (consulta, férias) ou toda semana
 * (almoço, folga). Bloqueado, ele não é escolhido nos pedidos nem recebe os avisos da equipe.
 */
export function BloqueiosDoProfissional({
  profissional,
  token,
  aoMudar,
  aoFechar,
}: {
  profissional: Funcionario;
  token: string | null;
  aoMudar: () => Promise<void>;
  aoFechar: () => void;
}) {
  const tema = useTheme();
  const [tipo, setTipo] = useState<Tipo>('pontual');
  const [deDia, setDeDia] = useState(hoje);
  const [ateDia, setAteDia] = useState(hoje);
  const [dias, setDias] = useState<string[]>([]);
  const [diaTodo, setDiaTodo] = useState(false);
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [motivo, setMotivo] = useState('');
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const bloqueios = (profissional.bloqueios ?? []).filter((b) => (tipo === 'pontual') === !!b.inicio);
  const caminho = `/restaurantes/meu/funcionarios/${profissional.id}/bloqueios`;

  async function chamar(fazer: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await fazer();
      await aoMudar();
      return true;
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      return false;
    } finally {
      setOcupado(false);
    }
  }

  /** O que vai para a API, ou o texto do que falta corrigir. */
  function montar(): Record<string, unknown> | string {
    if (!diaTodo && (!HORA.test(de) || !HORA.test(ate))) return 'Informe as horas no formato 12:00.';
    if (tipo === 'recorrente') {
      if (!dias.length) return 'Escolha pelo menos um dia da semana.';
      if (!diaTodo && de === ate) return 'O fim precisa ser diferente do começo.';
      return { dias: dias.map(Number), de: diaTodo ? '00:00' : de, ate: diaTodo ? '00:00' : ate };
    }
    const [primeiro, ultimo] = [lerData(deDia), lerData(ateDia)];
    if (!primeiro || !ultimo) return 'Informe os dias no formato DD/MM/AAAA.';
    const inicio = instante(primeiro, diaTodo ? '00:00' : de);
    const fim = diaTodo ? new Date(instante(ultimo, '00:00').getTime() + DIA_MS) : instante(ultimo, ate);
    if (inicio >= fim) return 'O fim do bloqueio precisa ser depois do começo.';
    return { inicio: inicio.toISOString(), fim: fim.toISOString() };
  }

  async function adicionar() {
    const corpo = montar();
    if (typeof corpo === 'string') {
      setErro(corpo);
      return;
    }
    const certo = await chamar(() =>
      api(caminho, { metodo: 'POST', token, corpo: { ...corpo, motivo: motivo.trim() || null } }),
    );
    if (!certo) return;
    setDias([]);
    setDe('');
    setAte('');
    setMotivo('');
  }

  async function excluir(id: string) {
    if (await chamar(() => api(`${caminho}/${id}`, { metodo: 'DELETE', token }))) setExcluindo(null);
  }

  return (
    <View
      style={{
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tema.border,
        backgroundColor: tema.background,
      }}>
      <ThemedText type="smallBold">Bloqueios de horário</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        No horário bloqueado, {profissional.nome.split(' ')[0]} não pode ser escolhido nos pedidos nem recebe os avisos da
        equipe. A entrada no painel continua liberada.
      </ThemedText>
      <Pilulas
        opcoes={TIPOS}
        valor={tipo}
        aoEscolher={(t) => {
          setTipo(t);
          setErro(null);
        }}
      />

      {bloqueios.map((b) => (
        <View key={b.id} style={{ gap: Spacing.one, borderBottomWidth: 1, borderColor: tema.border, paddingVertical: Spacing.two }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold">{descrever(b)}</ThemedText>
              {b.motivo ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {b.motivo}
                </ThemedText>
              ) : null}
            </View>
            {excluindo === b.id ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Excluir bloqueio: ${descrever(b)}`}
                onPress={() => setExcluindo(b.id)}
                style={{ padding: Spacing.two }}>
                <ThemedText type="small" style={{ color: tema.danger }}>
                  Excluir
                </ThemedText>
              </Pressable>
            )}
          </View>
          {excluindo === b.id ? (
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <View style={{ flex: 1 }}>
                <Botao titulo="Voltar" variante="secundario" onPress={() => setExcluindo(null)} />
              </View>
              <View style={{ flex: 1 }}>
                <Botao titulo="Sim, excluir" carregando={ocupado} onPress={() => void excluir(b.id)} />
              </View>
            </View>
          ) : null}
        </View>
      ))}
      {bloqueios.length ? null : (
        <ThemedText type="small" themeColor="textSecondary">
          {tipo === 'pontual' ? 'Nenhum bloqueio pontual.' : 'Nenhum bloqueio que se repete toda semana.'}
        </ThemedText>
      )}

      {tipo === 'recorrente' ? (
        <Marcadores
          opcoes={DIAS}
          marcados={dias}
          aoTocar={(d) => setDias((l) => (l.includes(d) ? l.filter((x) => x !== d) : [...l, d]))}
        />
      ) : (
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Campo
              rotulo="Do dia"
              placeholder="DD/MM/AAAA"
              keyboardType="number-pad"
              value={deDia}
              onChangeText={(t) => setDeDia(mascaraData(t))}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Campo
              rotulo="Até o dia"
              placeholder="DD/MM/AAAA"
              keyboardType="number-pad"
              value={ateDia}
              onChangeText={(t) => setAteDia(mascaraData(t))}
            />
          </View>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        <ThemedText type="small" style={{ flex: 1 }}>
          O dia todo
        </ThemedText>
        <Switch
          accessibilityLabel="Bloquear o dia todo"
          value={diaTodo}
          onValueChange={setDiaTodo}
          trackColor={{ true: tema.primary, false: tema.border }}
          thumbColor="#ffffff"
        />
      </View>
      {diaTodo ? null : (
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Campo
              rotulo="Das"
              placeholder="12:00"
              keyboardType="number-pad"
              value={de}
              onChangeText={(t) => setDe(mascaraHora(t))}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Campo
              rotulo="Às"
              placeholder="13:00"
              keyboardType="number-pad"
              value={ate}
              onChangeText={(t) => setAte(mascaraHora(t))}
            />
          </View>
        </View>
      )}
      <Campo
        rotulo="Motivo (opcional)"
        placeholder={tipo === 'pontual' ? 'Ex.: férias' : 'Ex.: folga'}
        value={motivo}
        onChangeText={setMotivo}
        maxLength={120}
      />
      <Erro mensagem={erro} />
      <Botao titulo="Adicionar bloqueio" carregando={ocupado} onPress={() => void adicionar()} />
      <Botao titulo="Fechar" variante="secundario" onPress={aoFechar} />
    </View>
  );
}
