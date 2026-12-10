import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Cardapio, ItemCardapio, SaldoFidelidade } from '@/lib/api';
import { textoFidelidade } from '@/lib/fidelidade';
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
}: {
  item: ItemCardapio;
  escolha?: { quantidade: number; adicionais: string[] };
  aoMudar: (e: { quantidade: number; adicionais: string[] }) => void;
  /** Mostra o selo do programa de fidelidade (só no delivery e na retirada, que contam para o brinde). */
  mostrarFidelidade?: boolean;
  /** Quanto o cliente logado já comprou do produto. */
  saldo?: SaldoFidelidade;
}) {
  const tema = useTheme();
  const comFidelidade = mostrarFidelidade && !!item.fidelidadeMeta;
  const quantidade = escolha?.quantidade ?? 0;
  const adicionais = escolha?.adicionais ?? [];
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
          borderColor: quantidade > 0 ? tema.primary : comFidelidade ? tema.success : tema.border,
          borderWidth: comFidelidade && quantidade === 0 ? 1.5 : 1,
          backgroundColor: tema.background,
        },
      ]}>
      <View style={estilos.linha}>
        <Miniatura url={item.fotoUrl} rotulo={item.nome} tamanho={96} />
        <View style={{ flex: 1, gap: Spacing.half }}>
          {comFidelidade ? (
            <View style={[estilos.etiqueta, { backgroundColor: tema.success }]}>
              <Ionicons name="gift" size={12} color="#ffffff" />
              <ThemedText type="small" style={estilos.textoEtiqueta}>
                Fidelidade
              </ThemedText>
            </View>
          ) : null}
          <ThemedText type="smallBold">{item.nome}</ThemedText>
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
        </View>
      </View>
      {comFidelidade ? <CartaoFidelidade meta={item.fidelidadeMeta!} saldo={saldo} /> : null}
      <View style={estilos.rodape}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {formatarPreco(item.precoCentavos + extrasDe(item, adicionais))}
        </ThemedText>
        {quantidade === 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Escolher ${item.nome}`}
            onPress={() => mudarQuantidade(1)}
            style={[estilos.escolher, { backgroundColor: tema.primary }]}>
            <ThemedText type="smallBold" style={{ color: tema.onPrimary }}>
              Escolher
            </ThemedText>
          </Pressable>
        ) : (
          <View style={estilos.quantidade}>
            <BotaoRedondo texto="−" rotulo={`Tirar um ${item.nome}`} onPress={() => mudarQuantidade(quantidade - 1)} />
            <ThemedText type="smallBold" style={{ minWidth: 24, textAlign: 'center' }}>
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

/**
 * Cartão de fidelidade do produto: "Compre 10, ganhe 1 grátis", com um carimbo por unidade comprada
 * (quando o cliente está logado) e o aviso do brinde já ganho.
 */
function CartaoFidelidade({ meta, saldo }: { meta: number; saldo?: SaldoFidelidade }) {
  const tema = useTheme();
  const progresso = saldo?.progresso ?? 0;
  const ganhos = saldo?.disponiveis ?? 0;
  const detalhe = ganhos
    ? `Você ganhou ${ganhos} grátis! Entra sozinho no próximo pedido deste produto.`
    : saldo
      ? progresso
        ? `Você já comprou ${progresso} de ${meta}. Faltam ${meta - progresso} para ganhar 1 grátis.`
        : `Cada unidade que você comprar conta. Na ${meta + 1}ª, é por conta da casa.`
      : 'Entre com seu celular no pedido para juntar suas compras.';
  // Até 12, um carimbo por unidade; acima disso, uma barra.
  const carimbos = saldo && meta <= 12;
  return (
    <View
      accessibilityLabel={`Programa de fidelidade: ${textoFidelidade(meta)}. ${detalhe}`}
      style={[estilos.fidelidade, { backgroundColor: tema.success + '14', borderColor: tema.success + '55' }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.one }}>
        <Ionicons name="gift-outline" size={18} color={tema.success} />
        <ThemedText type="smallBold" style={{ color: tema.success, flex: 1 }}>
          {textoFidelidade(meta)}
        </ThemedText>
      </View>
      {carimbos ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {Array.from({ length: meta }, (_, n) => (
            <View
              key={n}
              style={[
                estilos.carimbo,
                { borderColor: tema.success, backgroundColor: n < progresso ? tema.success : 'transparent' },
              ]}>
              {n < progresso ? <Ionicons name="checkmark" size={14} color="#ffffff" /> : null}
            </View>
          ))}
          <View
            style={[
              estilos.carimbo,
              ganhos
                ? { borderColor: tema.success, backgroundColor: tema.success }
                : { borderColor: tema.success, borderStyle: 'dashed' },
            ]}>
            <Ionicons name="gift" size={13} color={ganhos ? '#ffffff' : tema.success} />
          </View>
        </View>
      ) : saldo ? (
        <View style={[estilos.barra, { backgroundColor: tema.success + '33' }]}>
          <View
            style={{
              width: `${(progresso / meta) * 100}%`,
              height: '100%',
              backgroundColor: tema.success,
              borderRadius: 4,
            }}
          />
        </View>
      ) : null}
      <ThemedText type="small" style={ganhos ? { color: tema.success, fontWeight: 700 } : undefined}>
        {detalhe}
      </ThemedText>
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
  fidelidade: { borderWidth: 1, borderRadius: 12, padding: Spacing.two, gap: Spacing.one },
  carimbo: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barra: { height: 8, borderRadius: 4, overflow: 'hidden' },
});
