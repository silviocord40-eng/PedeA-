import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { type Barra, BarrasHorizontais, BarrasVerticais, Pizza } from '@/components/graficos';
import { Filtro, Numero } from '@/components/painel';
import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Avaliacoes, ErroApi } from '@/lib/api';
import { formatarData, formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Periodo = '7d' | '30d' | 'mes' | 'mes_passado' | '90d';
type Modo = 'todos' | 'delivery' | 'retirada' | 'mesa';
type Lista = 'todas' | 'comentario' | 'baixas';

const PERIODOS: { valor: Periodo; rotulo: string }[] = [
  { valor: '7d', rotulo: '7 dias' },
  { valor: '30d', rotulo: '30 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes_passado', rotulo: 'Mês passado' },
  { valor: '90d', rotulo: '90 dias' },
];
const MODOS: { valor: Modo; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'delivery', rotulo: 'Delivery' },
  { valor: 'retirada', rotulo: 'Retirada' },
  { valor: 'mesa', rotulo: 'Mesa' },
];
const LISTAS: { valor: Lista; rotulo: string }[] = [
  { valor: 'todas', rotulo: 'Todas' },
  { valor: 'comentario', rotulo: 'Com comentário' },
  { valor: 'baixas', rotulo: 'Notas de 0 a 6' },
];
const NOME_MODO = { delivery: 'Delivery', retirada: 'Retirada', mesa: 'Mesa', balcao: 'Balcão' } as const;

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function intervalo(p: Periodo): { de: string; ate: string } {
  const hoje = new Date();
  const menos = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n);
  switch (p) {
    case '7d':
      return { de: iso(menos(6)), ate: iso(hoje) };
    case '30d':
      return { de: iso(menos(29)), ate: iso(hoje) };
    case '90d':
      return { de: iso(menos(89)), ate: iso(hoje) };
    case 'mes':
      return { de: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: iso(hoje) };
    case 'mes_passado':
      return {
        de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
        ate: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0)),
      };
  }
}

const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const decimal = (n: number) => String(n).replace('.', ',');
const pct = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)}%` : '0%');

/** Avaliações que os clientes deram aos pedidos, com gráficos: média, notas, NPS e comentários. */
export default function AvaliacoesTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [periodo, setPeriodo] = useState<Periodo>('30d');
  const [modo, setModo] = useState<Modo>('todos');
  const [lista, setLista] = useState<Lista>('todas');
  const [dados, setDados] = useState<Avaliacoes | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    const { de, ate } = intervalo(periodo);
    setCarregando(true);
    setErro(null);
    try {
      setDados(await api<Avaliacoes>(`/restaurantes/meu/avaliacoes?de=${de}&ate=${ate}&modo=${modo}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setCarregando(false);
    }
  }, [token, periodo, modo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const barrasNotas = useMemo<Barra[]>(
    () =>
      dados?.distribuicao.map((d) => ({
        chave: String(d.nota),
        rotulo: String(d.nota),
        valor: d.quantidade,
        detalhe: `${plural(d.quantidade, 'avaliação', 'avaliações')} (${pct(d.quantidade, dados.resumo.avaliacoes)})`,
      })) ?? [],
    [dados],
  );

  const barrasDia = useMemo<Barra[]>(
    () =>
      dados?.porDia.map((d) => ({
        chave: d.dia,
        rotulo: diaCurto(d.dia),
        valor: d.media ?? 0,
        detalhe:
          d.media === null
            ? 'sem avaliações'
            : `média ${decimal(d.media)} · ${plural(d.avaliacoes, 'avaliação', 'avaliações')}`,
      })) ?? [],
    [dados],
  );

  const barrasModo = useMemo<Barra[]>(
    () =>
      dados
        ? (['delivery', 'retirada', 'mesa'] as const)
            .filter((m) => dados.porModo[m])
            .map((m) => ({
              chave: m,
              rotulo: NOME_MODO[m],
              valor: dados.porModo[m]!.media ?? 0,
              detalhe: `média ${decimal(dados.porModo[m]!.media ?? 0)} · ${plural(dados.porModo[m]!.avaliacoes, 'avaliação', 'avaliações')}`,
            }))
        : [],
    [dados],
  );

  const ultimas = useMemo(
    () =>
      (dados?.ultimas ?? []).filter((a) =>
        lista === 'comentario' ? !!a.observacao : lista === 'baixas' ? a.nota <= 6 : true,
      ),
    [dados, lista],
  );

  const r = dados?.resumo;
  const corNota = (n: number) => (n >= 9 ? tema.success : n >= 7 ? tema.text : tema.danger);

  return (
    <Tela>
      <ThemedText type="subtitle">Avaliações dos clientes</ThemedText>

      <Filtro opcoes={PERIODOS} valor={periodo} aoMudar={setPeriodo} rotulo="Período" />
      <Filtro opcoes={MODOS} valor={modo} aoMudar={setModo} rotulo="Tipo de pedido" />

      <Erro mensagem={erro} />
      {!dados ? <ActivityIndicator /> : null}

      {dados && r ? (
        <View style={{ gap: Spacing.three, opacity: carregando ? 0.5 : 1 }}>
          <View style={estilos.grade}>
            <Numero
              rotulo="Nota média"
              valor={r.media === null ? '—' : `${decimal(r.media)} / 10`}
              nota={r.avaliacoes ? plural(r.avaliacoes, 'avaliação', 'avaliações') : 'nenhuma avaliação no período'}
            />
            <Numero
              rotulo="NPS"
              valor={r.nps === null ? '—' : String(r.nps)}
              nota="% de notas 9 e 10 menos % de notas 0 a 6"
            />
            <Numero rotulo="Avaliações" valor={String(r.avaliacoes)} />
            <Numero
              rotulo="Com comentário"
              valor={String(r.comComentario)}
              nota={r.avaliacoes ? `${pct(r.comComentario, r.avaliacoes)} das avaliações` : undefined}
            />
          </View>

          {r.avaliacoes === 0 ? (
            <Cartao>
              <ThemedText type="small" themeColor="textSecondary">
                Nenhum cliente avaliou um pedido neste período. O cliente avalia de 0 a 10 depois que o pedido chega.
              </ThemedText>
            </Cartao>
          ) : (
            <>
              <Cartao>
                <ThemedText type="smallBold">Satisfação dos clientes</ThemedText>
                <Pizza
                  titulo="Satisfação dos clientes"
                  total={plural(r.avaliacoes, 'avaliação', 'avaliações')}
                  fatias={[
                    {
                      chave: 'promotores',
                      cor: 2,
                      rotulo: 'Satisfeitos (9 e 10)',
                      valor: r.promotores,
                      detalhe: plural(r.promotores, 'avaliação', 'avaliações'),
                    },
                    {
                      chave: 'neutros',
                      cor: 3,
                      rotulo: 'Neutros (7 e 8)',
                      valor: r.neutros,
                      detalhe: plural(r.neutros, 'avaliação', 'avaliações'),
                    },
                    {
                      chave: 'detratores',
                      cor: 1,
                      rotulo: 'Insatisfeitos (0 a 6)',
                      valor: r.detratores,
                      detalhe: plural(r.detratores, 'avaliação', 'avaliações'),
                    },
                  ]}
                />
              </Cartao>

              <Cartao>
                <ThemedText type="smallBold">Quantas avaliações de cada nota</ThemedText>
                <BarrasVerticais
                  titulo="Avaliações por nota"
                  barras={barrasNotas}
                  formatarEixo={(v) => plural(v, 'avaliação', 'avaliações')}
                  rotulosMax={11}
                  altura={130}
                />
              </Cartao>

              <Cartao>
                <ThemedText type="smallBold">Nota média por dia</ThemedText>
                <BarrasVerticais
                  titulo="Nota média por dia"
                  barras={barrasDia}
                  formatarEixo={(v) => `nota ${decimal(Math.round(v * 10) / 10)}`}
                />
              </Cartao>

              {modo === 'todos' && barrasModo.length > 1 ? (
                <Cartao>
                  <ThemedText type="smallBold">Nota média por tipo de pedido</ThemedText>
                  <BarrasHorizontais titulo="Nota média por tipo de pedido" barras={barrasModo} />
                </Cartao>
              ) : null}

              <Cartao>
                <View style={{ gap: Spacing.two }}>
                  <ThemedText type="smallBold">Últimas avaliações</ThemedText>
                  <Filtro opcoes={LISTAS} valor={lista} aoMudar={setLista} rotulo="Mostrar" />
                </View>
                {ultimas.length === 0 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Nenhuma avaliação com esse filtro.
                  </ThemedText>
                ) : (
                  <View style={{ gap: Spacing.three }}>
                    {ultimas.map((a) => (
                      <View
                        key={a.pedidoId}
                        style={[estilos.avaliacao, { borderColor: tema.border }]}
                        accessible
                        accessibilityLabel={`Nota ${a.nota} de 10, pedido ${a.numero}`}>
                        <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'baseline' }}>
                          <ThemedText type="subtitle" style={{ fontSize: 22, lineHeight: 28, color: corNota(a.nota) }}>
                            {a.nota}/10
                          </ThemedText>
                          <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }} numberOfLines={1}>
                            #{a.numero} · {NOME_MODO[a.modo]}
                            {a.cliente ? ` · ${a.cliente}` : ''}
                          </ThemedText>
                        </View>
                        {a.observacao ? <ThemedText type="small">“{a.observacao}”</ThemedText> : null}
                        <ThemedText type="small" themeColor="textSecondary">
                          {formatarData(a.avaliadoEm)} · {formatarPreco(a.totalCentavos)}
                        </ThemedText>
                      </View>
                    ))}
                  </View>
                )}
                {dados.ultimas.length === 50 ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Mostrando as 50 mais recentes do período.
                  </ThemedText>
                ) : null}
              </Cartao>
            </>
          )}
        </View>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  avaliacao: { gap: Spacing.one, paddingBottom: Spacing.three, borderBottomWidth: StyleSheet.hairlineWidth },
});
