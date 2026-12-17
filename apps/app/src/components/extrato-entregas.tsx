import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Filtro, Numero } from '@/components/painel';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';

/**
 * Resposta de GET /restaurantes/meu/entregadores/:id/extrato (painel do dono) e de GET /entregador/extrato
 * (o próprio entregador, que traz também quanto cada restaurante deve).
 */
interface Extrato {
  entregador?: { id: string; nome: string; ativo: boolean };
  restaurantes?: { id: string; nome: string; quantidade: number; totalCentavos: number }[];
  de: string;
  ate: string;
  quantidade: number;
  totalCentavos: number;
  entregas: {
    id: string;
    numero: string;
    criadoEm: string;
    nomeCliente: string | null;
    enderecoEntrega: string | null;
    taxaEntregaCentavos: number;
    totalCentavos: number;
    restaurante?: string;
  }[];
}

type Periodo = 'hoje' | '7d' | '15d' | 'mes' | 'mes_passado' | 'outro';

const PERIODOS: { valor: Periodo; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: '7d', rotulo: '7 dias' },
  { valor: '15d', rotulo: '15 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes_passado', rotulo: 'Mês passado' },
  { valor: 'outro', rotulo: 'Escolher datas' },
];

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function intervalo(p: Exclude<Periodo, 'outro'>): { de: string; ate: string } {
  const hoje = new Date();
  const menos = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n);
  switch (p) {
    case 'hoje':
      return { de: iso(hoje), ate: iso(hoje) };
    case '7d':
      return { de: iso(menos(6)), ate: iso(hoje) };
    case '15d':
      return { de: iso(menos(14)), ate: iso(hoje) };
    case 'mes':
      return { de: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: iso(hoje) };
    case 'mes_passado':
      return {
        de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
        ate: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0)),
      };
  }
}

/** "2026-12-09" → "09/12/2026" */
const diaBr = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** Máscara DD/MM/AAAA enquanto digita. */
function mascaraData(texto: string) {
  const n = texto.replace(/\D/g, '').slice(0, 8);
  if (n.length <= 2) return n;
  if (n.length <= 4) return `${n.slice(0, 2)}/${n.slice(2)}`;
  return `${n.slice(0, 2)}/${n.slice(2, 4)}/${n.slice(4)}`;
}

/** "09/12/2026" → "2026-12-09", ou null se a data não existe. */
function lerData(texto: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  if (!m) return null;
  const [, d, mes, a] = m;
  const data = new Date(Number(a), Number(mes) - 1, Number(d));
  if (data.getDate() !== Number(d) || data.getMonth() !== Number(mes) - 1) return null;
  return `${a}-${mes}-${d}`;
}

const dataHora = (isoTexto: string) =>
  new Date(isoTexto).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

/**
 * Valor de cada entrega concluída (a taxa de entrega) e o total a receber no período escolhido. Usado no painel do
 * dono (um entregador) e na tela do próprio entregador (o que cada restaurante deve a ele).
 */
export function ExtratoEntregas({
  token,
  caminho,
  titulo,
  descricao,
}: {
  token: string | null;
  /** Endereço da API, sem o período (ex.: /entregador/extrato). */
  caminho: string | null;
  titulo: (dados: Extrato | null) => string;
  descricao: (nome: string) => string;
}) {
  const tema = useTheme();
  const [periodo, setPeriodo] = useState<Periodo>('hoje');
  const [deTexto, setDeTexto] = useState('');
  const [ateTexto, setAteTexto] = useState('');
  /** Datas escolhidas à mão, já conferidas, aplicadas ao tocar em "Ver período". */
  const [escolhido, setEscolhido] = useState<{ de: string; ate: string } | null>(null);
  const [dados, setDados] = useState<Extrato | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const faixa = periodo === 'outro' ? escolhido : intervalo(periodo);
  const de = faixa?.de;
  const ate = faixa?.ate;

  const carregar = useCallback(async () => {
    if (!token || !caminho || !de || !ate) return;
    try {
      setDados(
        await api<Extrato>(`${caminho}?de=${de}&ate=${ate}`, { token }),
      );
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, caminho, de, ate]);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  function mudarPeriodo(p: Periodo) {
    setPeriodo(p);
    setDados(null);
    setErro(null);
  }

  function aplicarDatas() {
    const inicio = lerData(deTexto);
    const fim = lerData(ateTexto);
    if (!inicio || !fim) {
      setErro('Digite as duas datas no formato DD/MM/AAAA.');
      return;
    }
    if (inicio > fim) {
      setErro('A data inicial deve ser antes da data final.');
      return;
    }
    setErro(null);
    setDados(null);
    setEscolhido({ de: inicio, ate: fim });
  }

  const nome = titulo(dados);

  return (
    <>
      <ThemedText type="subtitle">{nome}</ThemedText>
      <ThemedText themeColor="textSecondary">{descricao(nome)}</ThemedText>

      <Filtro opcoes={PERIODOS} valor={periodo} aoMudar={mudarPeriodo} rotulo="Período" />

      {periodo === 'outro' ? (
        <Cartao>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="De"
                placeholder="DD/MM/AAAA"
                keyboardType="number-pad"
                value={deTexto}
                onChangeText={(t) => setDeTexto(mascaraData(t))}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="Até"
                placeholder="DD/MM/AAAA"
                keyboardType="number-pad"
                value={ateTexto}
                onChangeText={(t) => setAteTexto(mascaraData(t))}
              />
            </View>
          </View>
          <Botao titulo="Ver período" onPress={aplicarDatas} />
        </Cartao>
      ) : null}

      <Erro mensagem={erro} />
      {faixa && !dados && !erro ? <ActivityIndicator /> : null}

      {dados ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {dados.de === dados.ate ? diaBr(dados.de) : `De ${diaBr(dados.de)} até ${diaBr(dados.ate)}`}
          </ThemedText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            <Numero rotulo="Total a receber" valor={formatarPreco(dados.totalCentavos)} />
            <Numero rotulo="Entregas" valor={String(dados.quantidade)} />
          </View>

          {dados.restaurantes && dados.restaurantes.length > 1 ? (
            <Cartao>
              <ThemedText type="smallBold">Por restaurante</ThemedText>
              {dados.restaurantes.map((r) => (
                <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                  <ThemedText type="small" style={{ flex: 1 }}>
                    {r.nome} · {r.quantidade} {r.quantidade === 1 ? 'entrega' : 'entregas'}
                  </ThemedText>
                  <ThemedText type="smallBold">{formatarPreco(r.totalCentavos)}</ThemedText>
                </View>
              ))}
            </Cartao>
          ) : null}

          {dados.entregas.length === 0 ? (
            <ThemedText themeColor="textSecondary">Nenhuma entrega concluída neste período.</ThemedText>
          ) : (
            <Cartao>
              <ThemedText type="smallBold">Entregas</ThemedText>
              {dados.entregas.map((e) => (
                <View
                  key={e.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: Spacing.two,
                    paddingVertical: Spacing.one,
                    borderBottomWidth: 1,
                    borderBottomColor: tema.border,
                  }}>
                  <View style={{ flex: 1 }}>
                    <ThemedText type="small">
                      #{e.numero} · {dataHora(e.criadoEm)}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {[e.restaurante, e.nomeCliente, e.enderecoEntrega].filter(Boolean).join(' · ')}
                    </ThemedText>
                  </View>
                  <ThemedText type="smallBold">{formatarPreco(e.taxaEntregaCentavos)}</ThemedText>
                </View>
              ))}
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <ThemedText type="smallBold" style={{ flex: 1 }}>
                  Total a receber
                </ThemedText>
                <ThemedText type="smallBold" style={{ color: tema.success }}>
                  {formatarPreco(dados.totalCentavos)}
                </ThemedText>
              </View>
            </Cartao>
          )}
        </>
      ) : null}
    </>
  );
}
