import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { type Barra, BarrasHorizontais, BarrasVerticais } from '@/components/graficos';
import { Filtro, Numero } from '@/components/painel';
import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Metricas, ROTULO_DESPESA } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Periodo = 'hoje' | '7d' | '30d' | 'mes' | 'mes_passado';
type Modo = 'todos' | 'delivery' | 'retirada' | 'mesa';
type Ranking = 'faturamento' | 'quantidade' | 'lucro';

const PERIODOS: { valor: Periodo; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: '7d', rotulo: '7 dias' },
  { valor: '30d', rotulo: '30 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes_passado', rotulo: 'Mês passado' },
];
const MODOS: { valor: Modo; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'delivery', rotulo: 'Delivery' },
  { valor: 'retirada', rotulo: 'Retirada' },
  { valor: 'mesa', rotulo: 'Mesa' },
];
const RANKINGS: { valor: Ranking; rotulo: string }[] = [
  { valor: 'faturamento', rotulo: 'Faturamento' },
  { valor: 'quantidade', rotulo: 'Mais pedidos' },
  { valor: 'lucro', rotulo: 'Lucro' },
];
const NOME_PAGAMENTO = {
  pix: 'Pix',
  cartao: 'Crédito',
  pix_entrega: 'Pix na entrega',
  credito_entrega: 'Crédito na entrega',
  debito: 'Débito',
  dinheiro: 'Dinheiro',
  no_local: 'No local (mesa)',
} as const;

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function intervalo(p: Periodo): { de: string; ate: string } {
  const hoje = new Date();
  const menos = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n);
  switch (p) {
    case 'hoje':
      return { de: iso(hoje), ate: iso(hoje) };
    case '7d':
      return { de: iso(menos(6)), ate: iso(hoje) };
    case '30d':
      return { de: iso(menos(29)), ate: iso(hoje) };
    case 'mes':
      return { de: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), ate: iso(hoje) };
    case 'mes_passado':
      return {
        de: iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)),
        ate: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0)),
      };
  }
}

/** "2026-12-09" → "09/12" */
const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Valor curto para o eixo: R$ 1,2 mil. */
function precoCurto(centavos: number) {
  const reais = centavos / 100;
  return reais >= 1000 ? `R$ ${(reais / 1000).toFixed(1).replace('.', ',')} mil` : formatarPreco(centavos);
}

export default function MetricasTela() {
  const { token } = useExigirLogin();
  const [periodo, setPeriodo] = useState<Periodo>('30d');
  const [modo, setModo] = useState<Modo>('todos');
  const [ranking, setRanking] = useState<Ranking>('faturamento');
  const [dados, setDados] = useState<Metricas | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    const { de, ate } = intervalo(periodo);
    setCarregando(true);
    setErro(null);
    try {
      setDados(await api<Metricas>(`/restaurantes/meu/metricas?de=${de}&ate=${ate}&modo=${modo}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setCarregando(false);
    }
  }, [token, periodo, modo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const barrasDia = useMemo<Barra[]>(
    () =>
      dados?.porDia.map((d) => ({
        chave: d.dia,
        rotulo: diaCurto(d.dia),
        valor: d.faturamentoCentavos,
        detalhe: `${formatarPreco(d.faturamentoCentavos)} · ${plural(d.pedidos, 'pedido', 'pedidos')}`,
      })) ?? [],
    [dados],
  );

  const barrasHora = useMemo<Barra[]>(
    () =>
      dados?.porHora.map((h) => ({
        chave: String(h.hora),
        rotulo: `${h.hora}h`,
        valor: h.pedidos,
        detalhe: `${plural(h.pedidos, 'pedido', 'pedidos')} · ${formatarPreco(h.faturamentoCentavos)}`,
      })) ?? [],
    [dados],
  );

  const barrasProduto = useMemo<Barra[]>(() => {
    if (!dados) return [];
    const lista = dados.produtos.filter((p) => ranking !== 'lucro' || p.lucroCentavos !== null);
    const valor = (p: Metricas['produtos'][number]) =>
      ranking === 'quantidade' ? p.quantidade : ranking === 'lucro' ? p.lucroCentavos! : p.faturamentoCentavos;
    return [...lista]
      .sort((a, b) => valor(b) - valor(a))
      .slice(0, 10)
      .map((p) => ({
        chave: p.itemId ?? p.nome,
        rotulo: p.nome,
        valor: valor(p),
        detalhe:
          ranking === 'quantidade'
            ? plural(p.quantidade, 'vendido', 'vendidos')
            : ranking === 'lucro'
              ? `${formatarPreco(p.lucroCentavos!)} (${String(p.margemPercentual).replace('.', ',')}%)`
              : formatarPreco(p.faturamentoCentavos),
      }));
  }, [dados, ranking]);

  const r = dados?.resumo;

  return (
    <Tela>
      <ThemedText type="subtitle">Relatórios gerenciais</ThemedText>

      <Filtro opcoes={PERIODOS} valor={periodo} aoMudar={setPeriodo} rotulo="Período" />
      <Filtro opcoes={MODOS} valor={modo} aoMudar={setModo} rotulo="Tipo de pedido" />

      <Erro mensagem={erro} />
      {!dados ? <ActivityIndicator /> : null}

      {dados && r ? (
        <View style={{ gap: Spacing.three, opacity: carregando ? 0.5 : 1 }}>
          <View style={estilos.grade}>
            <Numero
              rotulo="Faturamento"
              valor={formatarPreco(r.faturamentoCentavos)}
              nota={r.taxasEntregaCentavos ? `inclui ${formatarPreco(r.taxasEntregaCentavos)} de entrega` : undefined}
            />
            <Numero
              rotulo="Pedidos"
              valor={String(r.pedidos)}
              nota={r.cancelados ? plural(r.cancelados, 'cancelado', 'cancelados') : undefined}
            />
            <Numero rotulo="Ticket médio" valor={formatarPreco(r.ticketMedioCentavos)} />
            <Numero rotulo="Itens vendidos" valor={String(r.itensVendidos)} />
            <Numero
              rotulo="Lucro sobre produtos"
              valor={r.faturamentoComCustoCentavos ? formatarPreco(r.lucroCentavos) : '—'}
              nota={
                r.itensSemCusto
                  ? `${plural(r.itensSemCusto, 'item vendido', 'itens vendidos')} sem custo cadastrado`
                  : r.faturamentoComCustoCentavos
                    ? `custo ${formatarPreco(r.custoCentavos)}`
                    : undefined
              }
            />
            <Numero rotulo="Cancelados" valor={String(r.cancelados)} />
          </View>

          <Resultado dados={dados} />

          <View style={estilos.grade}>
            <Numero
              rotulo="Produto mais pedido"
              valor={r.maisPedido?.nome ?? '—'}
              nota={r.maisPedido ? plural(r.maisPedido.quantidade, 'vendido', 'vendidos') : undefined}
              pequeno
            />
            <Numero
              rotulo="Produto mais rentável"
              valor={r.maisRentavel?.nome ?? '—'}
              nota={
                r.maisRentavel
                  ? `${formatarPreco(r.maisRentavel.lucroCentavos)} de lucro`
                  : 'cadastre o custo dos itens'
              }
              pequeno
            />
          </View>

          <Cartao>
            <ThemedText type="smallBold">Faturamento por dia</ThemedText>
            <BarrasVerticais titulo="Faturamento por dia" barras={barrasDia} formatarEixo={precoCurto} />
          </Cartao>

          <Cartao>
            <View style={{ gap: Spacing.two }}>
              <ThemedText type="smallBold">Produtos</ThemedText>
              <Filtro opcoes={RANKINGS} valor={ranking} aoMudar={setRanking} rotulo="Ordenar produtos por" />
            </View>
            {barrasProduto.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                {ranking === 'lucro'
                  ? 'Cadastre o custo dos itens no cardápio para ver o lucro por produto.'
                  : 'Nenhuma venda no período.'}
              </ThemedText>
            ) : (
              <BarrasHorizontais titulo="Ranking de produtos" barras={barrasProduto} />
            )}
          </Cartao>

          <Cartao>
            <ThemedText type="smallBold">Pedidos por horário</ThemedText>
            <BarrasVerticais
              titulo="Pedidos por horário"
              barras={barrasHora}
              formatarEixo={(v) => plural(v, 'pedido', 'pedidos')}
              altura={110}
            />
          </Cartao>

          <Cartao>
            <ThemedText type="smallBold">Por tipo de pedido</ThemedText>
            <BarrasHorizontais
              titulo="Faturamento por tipo de pedido"
              barras={(['delivery', 'retirada', 'mesa'] as const).map((m) => ({
                chave: m,
                rotulo: { delivery: 'Delivery', retirada: 'Retirada', mesa: 'Mesa' }[m],
                valor: dados.porModo[m]?.faturamentoCentavos ?? 0,
                detalhe: `${formatarPreco(dados.porModo[m]?.faturamentoCentavos ?? 0)} · ${plural(dados.porModo[m]?.pedidos ?? 0, 'pedido', 'pedidos')}`,
              }))}
            />
            <ThemedText type="smallBold">Por forma de pagamento</ThemedText>
            <BarrasHorizontais
              titulo="Faturamento por forma de pagamento"
              barras={(['pix', 'cartao', 'pix_entrega', 'credito_entrega', 'debito', 'dinheiro', 'no_local'] as const).map((f) => ({
                chave: f,
                rotulo: NOME_PAGAMENTO[f],
                valor: dados.porPagamento[f]?.faturamentoCentavos ?? 0,
                detalhe: `${formatarPreco(dados.porPagamento[f]?.faturamentoCentavos ?? 0)} · ${plural(dados.porPagamento[f]?.pedidos ?? 0, 'pedido', 'pedidos')}`,
              }))}
            />
          </Cartao>

          {dados.comissoes && dados.periodo.modo !== 'delivery' ? (
            <Cartao>
              <ThemedText type="smallBold">Comissão dos garçons</ThemedText>
              {dados.comissoes.garcons.length === 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Nenhum pedido de mesa com garçom no período. Escolha o garçom de cada mesa na tela Mesas.
                </ThemedText>
              ) : (
                <>
                  <View style={estilos.linhaTabela}>
                    <ThemedText type="smallBold" style={{ flex: 2 }}>
                      Garçom
                    </ThemedText>
                    <ThemedText type="smallBold" style={estilos.num}>
                      Pedidos
                    </ThemedText>
                    <ThemedText type="smallBold" style={estilos.num}>
                      Vendas
                    </ThemedText>
                    <ThemedText type="smallBold" style={estilos.num}>
                      Comissão
                    </ThemedText>
                  </View>
                  {dados.comissoes.garcons.map((g) => (
                    <View key={g.garcomId} style={estilos.linhaTabela}>
                      <ThemedText type="small" style={{ flex: 2 }} numberOfLines={2}>
                        {g.nome}
                      </ThemedText>
                      <ThemedText type="small" style={estilos.num}>
                        {g.pedidos}
                      </ThemedText>
                      <ThemedText type="small" style={estilos.num}>
                        {formatarPreco(g.vendasCentavos)}
                      </ThemedText>
                      <ThemedText type="small" style={estilos.num}>
                        {formatarPreco(g.comissaoCentavos)}
                      </ThemedText>
                    </View>
                  ))}
                  <View style={estilos.linhaTabela}>
                    <ThemedText type="smallBold" style={{ flex: 4 }}>
                      Total a pagar
                    </ThemedText>
                    <ThemedText type="smallBold" style={estilos.num}>
                      {formatarPreco(dados.comissoes.totalCentavos)}
                    </ThemedText>
                  </View>
                </>
              )}
              {dados.comissoes.semGarcom.pedidos > 0 ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {plural(dados.comissoes.semGarcom.pedidos, 'pedido', 'pedidos')} de mesa sem garçom (
                  {formatarPreco(dados.comissoes.semGarcom.vendasCentavos)}).
                </ThemedText>
              ) : null}
            </Cartao>
          ) : null}

          {dados.produtos.length > 0 ? (
            <Cartao>
              <ThemedText type="smallBold">Tabela de produtos</ThemedText>
              <View style={estilos.linhaTabela}>
                <ThemedText type="smallBold" style={{ flex: 2 }}>
                  Produto
                </ThemedText>
                <ThemedText type="smallBold" style={estilos.num}>
                  Qtd.
                </ThemedText>
                <ThemedText type="smallBold" style={estilos.num}>
                  Faturou
                </ThemedText>
                <ThemedText type="smallBold" style={estilos.num}>
                  Lucro
                </ThemedText>
              </View>
              {dados.produtos.map((p) => (
                <View key={p.itemId ?? p.nome} style={estilos.linhaTabela}>
                  <ThemedText type="small" style={{ flex: 2 }} numberOfLines={2}>
                    {p.nome}
                  </ThemedText>
                  <ThemedText type="small" style={estilos.num}>
                    {p.quantidade}
                  </ThemedText>
                  <ThemedText type="small" style={estilos.num}>
                    {formatarPreco(p.faturamentoCentavos)}
                  </ThemedText>
                  <ThemedText type="small" style={estilos.num}>
                    {p.lucroCentavos === null ? '—' : formatarPreco(p.lucroCentavos)}
                  </ThemedText>
                </View>
              ))}
            </Cartao>
          ) : null}
        </View>
      ) : null}
    </Tela>
  );
}

/** Lucro líquido: faturamento − custo dos produtos − comissões − despesas do período. */
function Resultado({ dados }: { dados: Metricas }) {
  const tema = useTheme();
  const r = dados.resultado;
  if (!r) {
    return (
      <Cartao>
        <ThemedText type="smallBold">Lucro líquido</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Escolha &quot;Todos&quot; em tipo de pedido para ver o lucro líquido: as despesas são do restaurante todo.
        </ThemedText>
      </Cartao>
    );
  }
  const linha = (
    rotulo: string,
    centavos: number,
    opcoes: { negrito?: boolean; menos?: boolean; cor?: string } = {},
  ) => (
    <View key={rotulo} style={{ flexDirection: 'row', gap: Spacing.two }}>
      <ThemedText type={opcoes.negrito ? 'smallBold' : 'small'} style={{ flex: 1 }}>
        {rotulo}
      </ThemedText>
      <ThemedText type={opcoes.negrito ? 'smallBold' : 'small'} style={opcoes.cor ? { color: opcoes.cor } : undefined}>
        {opcoes.menos && centavos > 0 ? '− ' : ''}
        {formatarPreco(Math.abs(centavos))}
        {!opcoes.menos && centavos < 0 ? ' (prejuízo)' : ''}
      </ThemedText>
    </View>
  );
  const positivo = r.lucroLiquidoCentavos >= 0;
  return (
    <Cartao>
      <ThemedText type="smallBold">Lucro líquido do período</ThemedText>
      <ThemedText type="title" style={{ color: positivo ? tema.success : tema.danger }}>
        {positivo ? '' : '− '}
        {formatarPreco(Math.abs(r.lucroLiquidoCentavos))}
      </ThemedText>
      {r.margemLiquidaPercentual !== null ? (
        <ThemedText type="small" themeColor="textSecondary">
          Margem líquida de {String(r.margemLiquidaPercentual).replace('.', ',')}% sobre o faturamento
        </ThemedText>
      ) : null}
      <View style={{ gap: Spacing.one, marginTop: Spacing.two }}>
        {linha('Faturamento', r.faturamentoCentavos)}
        {linha('Custo dos produtos', r.custoProdutosCentavos, { menos: true })}
        {r.comissoesCentavos ? linha('Comissões dos garçons', r.comissoesCentavos, { menos: true }) : null}
        {linha('Lucro bruto', r.lucroBrutoCentavos, { negrito: true })}
        {r.despesasPorCategoria.map((c) =>
          linha(ROTULO_DESPESA[c.categoria] ?? c.categoria, c.valorCentavos, { menos: true }),
        )}
        {r.despesasPorCategoria.length === 0 ? linha('Despesas', 0, { menos: true }) : null}
        {linha('Lucro líquido', r.lucroLiquidoCentavos, { negrito: true, cor: positivo ? tema.success : tema.danger })}
      </View>
      {r.itensSemCusto ? (
        <ThemedText type="small" themeColor="textSecondary">
          {plural(r.itensSemCusto, 'item vendido', 'itens vendidos')} sem custo cadastrado no cardápio: o lucro real é
          menor.
        </ThemedText>
      ) : null}
      {r.despesasCadastradas === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nenhuma despesa cadastrada ainda. Lance aluguel, folha e contas para ver o lucro de verdade.
        </ThemedText>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          As despesas fixas entram proporcionais aos dias do período.
        </ThemedText>
      )}
      <Pressable accessibilityRole="link" onPress={() => router.push('/restaurante/despesas')}>
        <ThemedText type="small" style={{ color: tema.primary }}>
          {r.despesasCadastradas === 0 ? 'Cadastrar despesas' : 'Ver e lançar despesas'}
        </ThemedText>
      </Pressable>
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  linhaTabela: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  num: { flex: 1, textAlign: 'right' },
});
