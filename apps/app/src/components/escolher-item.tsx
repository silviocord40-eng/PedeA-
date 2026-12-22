import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Cardapio, ItemCardapio, SaldoFidelidade } from '@/lib/api';
import { textoACaminho } from '@/lib/fidelidade';
import { formatarPreco } from '@/lib/formatar';

export interface Escolha {
  itemId: string;
  nome: string;
  quantidade: number;
  adicionais: string[];
  adicionaisTexto: string;
  precoUnitarioCentavos: number;
}

/** O que o cliente marcou em cada produto e ainda não salvou no carrinho. */
export type Selecao = Record<string, { quantidade: number; adicionais: string[] }>;

const extrasDe = (item: ItemCardapio, adicionais: string[]) =>
  item.grupos
    .flatMap((g) => g.adicionais)
    .filter((a) => adicionais.includes(a.id))
    .reduce((t, a) => t + a.precoCentavos, 0);

/** Grupo obrigatório que ainda não foi escolhido, se houver. */
export const grupoFaltando = (item: ItemCardapio, adicionais: string[]) =>
  item.grupos.find((g) => g.adicionais.filter((a) => adicionais.includes(a.id)).length < g.minimo);

const todosOsItens = (c: Cardapio) => [...c.categorias.flatMap((s) => s.itens), ...c.semCategoria];

/** Resumo da seleção: o que vai para o carrinho, total e o que ainda falta escolher. */
export function resumoDaSelecao(cardapio: Cardapio, selecao: Selecao) {
  const escolhas: Escolha[] = [];
  const pendentes: string[] = [];
  for (const item of todosOsItens(cardapio)) {
    const s = selecao[item.id];
    if (!s || s.quantidade <= 0) continue;
    if (grupoFaltando(item, s.adicionais)) {
      pendentes.push(item.nome);
      continue;
    }
    const todos = item.grupos.flatMap((g) => g.adicionais);
    escolhas.push({
      itemId: item.id,
      nome: item.nome,
      quantidade: s.quantidade,
      adicionais: s.adicionais,
      adicionaisTexto: todos
        .filter((a) => s.adicionais.includes(a.id))
        .map((a) => a.nome)
        .join(', '),
      precoUnitarioCentavos: item.precoCentavos + extrasDe(item, s.adicionais),
    });
  }
  return {
    escolhas,
    pendentes,
    quantidade: escolhas.reduce((t, e) => t + e.quantidade, 0),
    totalCentavos: escolhas.reduce((t, e) => t + e.precoUnitarioCentavos * e.quantidade, 0),
  };
}

/** Produto do cardápio com foto, descrição, preço e quantidade. As opções abrem ao escolher. */
export function ItemParaEscolher({
  item,
  escolha,
  aoMudar,
  mostrarFidelidade = false,
  saldo,
  soLeitura = false,
}: {
  item: ItemCardapio;
  escolha?: { quantidade: number; adicionais: string[] };
  aoMudar: (e: { quantidade: number; adicionais: string[] }) => void;
  /** Mostra o selo do programa de fidelidade (só no delivery e na retirada, que contam para o brinde). */
  mostrarFidelidade?: boolean;
  /** Quanto o cliente logado já comprou do produto. */
  saldo?: SaldoFidelidade;
  /** Só mostra o produto e o preço, sem escolher (mesa com cardápio manual: o pedido é com o garçom). */
  soLeitura?: boolean;
}) {
  const tema = useTheme();
  const comFidelidade = mostrarFidelidade && !!item.fidelidadeMeta;
  const quantidade = escolha?.quantidade ?? 0;
  const adicionais = escolha?.adicionais ?? [];
  const preco = formatarPreco(item.precoCentavos + extrasDe(item, adicionais));
  const faltando = quantidade > 0 ? grupoFaltando(item, adicionais) : undefined;
  const mudarQuantidade = (q: number) => aoMudar({ quantidade: Math.max(0, Math.min(50, q)), adicionais });

  function alternar(grupoId: string, adicionalId: string) {
    const grupo = item.grupos.find((g) => g.id === grupoId)!;
    const doGrupo = adicionais.filter((id) => grupo.adicionais.some((a) => a.id === id));
    let novos = adicionais;
    if (adicionais.includes(adicionalId)) novos = adicionais.filter((id) => id !== adicionalId);
    else if (grupo.maximo === 1) novos = [...adicionais.filter((id) => !doGrupo.includes(id)), adicionalId];
    else if (doGrupo.length < grupo.maximo) novos = [...adicionais, adicionalId];
    aoMudar({ quantidade, adicionais: novos });
  }

  return (
    <View
      style={[
        estilos.item,
        {
          borderColor: quantidade > 0 ? tema.primary : comFidelidade ? tema.success + '99' : tema.border,
          borderWidth: comFidelidade && quantidade === 0 ? 1.5 : 1,
          backgroundColor: tema.background,
        },
        comFidelidade ? { gap: 12 } : null,
      ]}>
      <View style={[estilos.linha, comFidelidade ? { alignItems: 'center' } : null]}>
        <Miniatura url={item.fotoUrl} rotulo={item.nome} tamanho={comFidelidade ? 64 : 96} />
        <View style={{ flex: 1, gap: Spacing.half }}>
          {comFidelidade ? (
            <View style={[estilos.etiqueta, { backgroundColor: tema.success }]}>
              <Ionicons name="gift" size={12} color="#ffffff" />
              <ThemedText type="small" style={estilos.textoEtiqueta}>
                Fidelidade
              </ThemedText>
            </View>
          ) : null}
          <ThemedText type="smallBold" style={comFidelidade ? { fontSize: 16, lineHeight: 24, fontWeight: 500 } : undefined}>
            {item.nome}
          </ThemedText>
          {item.descricao ? (
            <ThemedText type="small" themeColor="textSecondary">
              {item.descricao}
            </ThemedText>
          ) : null}
          {item.tempoPreparoMin ? (
            <ThemedText type="small" themeColor="textSecondary">
              Preparo: {item.tempoPreparoMin} min
            </ThemedText>
          ) : null}
          {comFidelidade ? (
            <ThemedText type="smallBold" style={{ color: tema.success }}>
              {preco}
            </ThemedText>
          ) : null}
        </View>
      </View>
      <View style={estilos.rodape}>
        {comFidelidade ? (
          <QuadroFidelidade nome={item.nome} meta={item.fidelidadeMeta!} saldo={saldo} />
        ) : (
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            {preco}
          </ThemedText>
        )}
        {soLeitura ? null : quantidade === 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Escolher ${item.nome}`}
            onPress={() => mudarQuantidade(1)}
            style={[
              estilos.escolher,
              { backgroundColor: tema.primary },
              comFidelidade ? { paddingHorizontal: Spacing.three } : null,
            ]}>
            <ThemedText type="smallBold" style={{ color: tema.onPrimary }}>
              Escolher
            </ThemedText>
          </Pressable>
        ) : (
          <View style={[estilos.quantidade, comFidelidade ? { gap: Spacing.half } : null]}>
            <BotaoRedondo texto="−" rotulo={`Tirar um ${item.nome}`} onPress={() => mudarQuantidade(quantidade - 1)} />
            <ThemedText type="smallBold" style={{ minWidth: comFidelidade ? 18 : 24, textAlign: 'center' }}>
              {quantidade}
            </ThemedText>
            <BotaoRedondo texto="+" rotulo={`Mais um ${item.nome}`} onPress={() => mudarQuantidade(quantidade + 1)} />
          </View>
        )}
      </View>

      {quantidade > 0 && item.grupos.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          {item.grupos.map((g) => (
            <View key={g.id} style={{ gap: Spacing.one }}>
              <ThemedText type="smallBold">
                {g.nome}{' '}
                <ThemedText
                  type="small"
                  themeColor={faltando?.id === g.id ? undefined : 'textSecondary'}
                  style={faltando?.id === g.id ? { color: tema.danger } : undefined}>
                  {g.minimo > 0
                    ? `(obrigatório, escolha ${g.minimo === g.maximo ? g.minimo : `${g.minimo} a ${g.maximo}`})`
                    : `(opcional, até ${g.maximo})`}
                </ThemedText>
              </ThemedText>
              {g.adicionais.map((a) => {
                const marcado = adicionais.includes(a.id);
                return (
                  <Pressable
                    key={a.id}
                    accessibilityRole={g.maximo === 1 ? 'radio' : 'checkbox'}
                    accessibilityState={{ checked: marcado }}
                    accessibilityLabel={a.nome}
                    onPress={() => alternar(g.id, a.id)}
                    style={[estilos.opcao, { borderColor: marcado ? tema.primary : tema.border }]}>
                    <ThemedText type="small" style={{ flex: 1 }}>
                      {marcado ? '● ' : '○ '}
                      {a.nome}
                    </ThemedText>
                    {a.precoCentavos ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        + {formatarPreco(a.precoCentavos)}
                      </ThemedText>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Até esta meta, um carimbo por unidade; acima dela, uma barra. */
const MAXIMO_DE_CARIMBOS = 15;

/**
 * Quadro de fidelidade do produto, no mesmo formato e tamanho do link do Agendar: "Junte 10 e ganhe 1 Açaí
 * grátis", os carimbos com o presente no fim e "3/10". Fica à esquerda do botão, na mesma linha.
 */
function QuadroFidelidade({ nome, meta, saldo }: { nome: string; meta: number; saldo?: SaldoFidelidade }) {
  const tema = useTheme();
  const verde = tema.success;
  const progresso = saldo?.progresso ?? 0;
  const ganhos = saldo?.disponiveis ?? 0;
  // Com brinde a usar, o cartão aparece completo; o que já conta para o próximo vai no texto.
  const marcados = ganhos ? meta : progresso;
  const pendentes = Math.min(saldo?.aCaminho ?? 0, meta - marcados);
  const titulo = `Junte ${meta} e ganhe 1 ${nome} grátis`;
  const situacao =
    ganhos > 1 ? `${ganhos} brindes liberados!` : ganhos ? 'Brinde liberado!' : `${marcados}/${meta}`;
  const avisos = [
    saldo ? null : 'Entre com seu celular para juntar carimbos.',
    ganhos && progresso ? `Já conta ${progresso} para o próximo.` : null,
    saldo ? textoACaminho(saldo) : null,
  ].filter((t) => t !== null);
  return (
    <View
      accessible
      accessibilityLabel={['Programa de fidelidade', titulo, saldo ? situacao : null, ...avisos]
        .filter(Boolean)
        .join('. ')}
      style={[estilos.quadro, { backgroundColor: verde + '0d', borderColor: verde + '4d' }]}>
      <View style={{ flexDirection: 'row', gap: Spacing.one }}>
        <Ionicons name="gift-outline" size={12} color={verde} style={{ marginTop: 1 }} />
        <ThemedText style={[estilos.textoQuadro, { flex: 1, color: verde, fontWeight: 600 }]}>{titulo}</ThemedText>
      </View>
      {saldo && meta > MAXIMO_DE_CARIMBOS ? (
        <View style={[estilos.barra, { backgroundColor: verde + '33' }]}>
          <View style={{ width: `${(marcados / meta) * 100}%`, backgroundColor: verde }} />
          <View style={{ width: `${(pendentes / meta) * 100}%`, backgroundColor: verde + '77' }} />
        </View>
      ) : null}
      {saldo ? (
        <View style={estilos.carimbos}>
          {meta <= MAXIMO_DE_CARIMBOS ? (
            <>
              {Array.from({ length: meta }, (_, n) => (
                <View
                  key={n}
                  style={[
                    estilos.carimbo,
                    { borderColor: verde },
                    n < marcados
                      ? { backgroundColor: verde }
                      : n < marcados + pendentes
                        ? { backgroundColor: verde + '2e', borderStyle: 'dashed' }
                        : null,
                  ]}
                />
              ))}
              <View
                style={[
                  estilos.presente,
                  { borderColor: verde },
                  ganhos ? { backgroundColor: verde } : { borderStyle: 'dashed' },
                ]}>
                <Ionicons name="gift-outline" size={10} color={ganhos ? '#ffffff' : verde} />
              </View>
            </>
          ) : null}
          <ThemedText style={[estilos.textoQuadro, { marginLeft: 2, color: verde, fontWeight: 600 }]}>
            {situacao}
          </ThemedText>
        </View>
      ) : null}
      {avisos.map((texto) => (
        <ThemedText key={texto} themeColor="textSecondary" style={estilos.textoQuadro}>
          {texto}
        </ThemedText>
      ))}
    </View>
  );
}

function BotaoRedondo({ texto, rotulo, onPress }: { texto: string; rotulo: string; onPress: () => void }) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      onPress={onPress}
      hitSlop={6}
      style={[estilos.redondo, { borderColor: tema.primary }]}>
      <ThemedText type="smallBold" style={{ color: tema.primary, fontSize: 20, lineHeight: 22 }}>
        {texto}
      </ThemedText>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  item: { borderWidth: 1, borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
  linha: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.three },
  rodape: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  escolher: { borderRadius: 999, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  quantidade: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  redondo: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opcao: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: Spacing.two },
  etiqueta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  textoEtiqueta: { color: '#ffffff', fontWeight: 700, fontSize: 12, lineHeight: 16 },
  // Medidas do quadro de fidelidade do Agendar.
  quadro: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6, gap: 4 },
  textoQuadro: { fontSize: 11, lineHeight: 14 },
  carimbos: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 2 },
  carimbo: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5 },
  presente: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barra: { height: 8, borderRadius: 4, overflow: 'hidden', flexDirection: 'row' },
});
