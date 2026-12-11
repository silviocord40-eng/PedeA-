import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Botao, Erro, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Pedido, type StatusPedido } from '@/lib/api';
import { avisar } from '@/lib/avisar';
import {
  COLUNAS,
  type ColunaCozinha,
  destino,
  duracao,
  filaDaCozinha,
  minutosDesde,
  passoDaCozinha,
  resumoProducao,
  type Urgencia,
  urgencia,
} from '@/lib/cozinha';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';
import { usePedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/** Cores fixas de urgência, fortes o bastante para ler de longe numa tela na parede da cozinha. */
const COR_URGENCIA: Record<Urgencia, string> = {
  normal: '#2B9A66',
  atencao: '#E8A100',
  atrasado: '#E03131',
};

/** A partir desta largura (tablet deitado, TV, computador), as colunas ficam lado a lado. */
const LARGURA_COLUNAS = 900;

/**
 * Painel da cozinha: só os pedidos a produzir e em produção, em letras grandes, com o tempo de cada um.
 * Um toque começa o preparo, outro marca como pronto (e o pedido sai da cozinha).
 * Toca um alerta quando chega um pedido novo para a cozinha (pago pelo app ou aceito pelo restaurante).
 */
export default function PainelCozinha() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const { width } = useWindowDimensions();
  const largo = width >= LARGURA_COLUNAS;

  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [coluna, setColuna] = useState<ColunaCozinha>('a_preparar');
  const [verResumo, setVerResumo] = useState(false);
  const [som, setSom] = useState(true);
  const [agora, setAgora] = useState(() => Date.now());
  /** Itens já feitos, riscados com um toque (só neste aparelho): "pedidoId:indice". */
  const [feitos, setFeitos] = useState<Set<string>>(new Set());
  /** Pedidos que já estavam na cozinha: o que chega de novo dispara o alerta. */
  const conhecidos = useRef<Set<string> | null>(null);
  const somRef = useRef(true);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const ativos = await api<Pedido[]>('/restaurantes/meu/pedidos', {
        token,
      });
      // Só o que a cozinha tem para fazer: a produzir (aceitos) e em produção.
      const naCozinha = ativos.filter((p) => p.status === 'aceito' || p.status === 'em_preparo');
      if (conhecidos.current) {
        const novos = naCozinha.filter((p) => p.status === 'aceito' && !conhecidos.current!.has(p.id));
        if (novos.length > 0 && somRef.current) {
          avisar(
            novos.length === 1 ? 'Pedido novo na cozinha' : `${novos.length} pedidos novos na cozinha`,
            novos.map((p) => `#${p.numero} · ${destino(p)}`).join('\n'),
            { som: true },
          );
        }
      }
      conhecidos.current = new Set(naCozinha.map((p) => p.id));
      setLista(naCozinha);
      setAgora(Date.now());
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Tempo real, com a conferência periódica de reserva (igual ao painel de pedidos).
  const aoVivo = usePedidosAoVivo(token, carregar);
  useIntervalo(carregar, aoVivo ? 60000 : 10000);
  // Os relógios dos cartões andam sozinhos.
  useIntervalo(() => setAgora(Date.now()), 15000);

  const fila = useMemo(() => filaDaCozinha(lista ?? []), [lista]);
  const resumo = useMemo(() => resumoProducao(lista ?? []), [lista]);

  async function mudar(pedido: Pedido, status: StatusPedido) {
    if (!token) return;
    // Mostra na hora (pronto sai da tela); se a API recusar, a recarga desfaz.
    setLista(
      (l) =>
        l
          ?.map((p) => (p.id === pedido.id ? { ...p, status, statusDesde: new Date().toISOString() } : p))
          .filter((p) => p.status === 'aceito' || p.status === 'em_preparo') ?? l,
    );
    try {
      await api(`/restaurantes/meu/pedidos/${pedido.id}/status`, {
        metodo: 'POST',
        token,
        corpo: { status },
      });
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
    carregar();
  }

  function alternarItem(chave: string) {
    setFeitos((f) => {
      const novo = new Set(f);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  const contagem = (c: ColunaCozinha) => fila[c].length;
  const colunasVisiveis = largo ? COLUNAS : COLUNAS.filter((c) => c.coluna === coluna);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tema.background }} edges={['bottom']}>
      <ScrollView contentContainerStyle={estilos.rolagem}>
        <View style={estilos.topo}>
          <ThemedText type="subtitle" style={{ flex: 1 }}>
            Cozinha
          </ThemedText>
          <ThemedText type="small" style={{ color: aoVivo ? tema.success : tema.textSecondary }}>
            {aoVivo ? '● Ao vivo' : '○ Reconectando…'}
          </ThemedText>
        </View>

        <View style={estilos.botoesTopo}>
          <Chave
            ativa={verResumo}
            rotulo={`Resumo de produção (${resumo.length})`}
            aoTocar={() => setVerResumo((v) => !v)}
          />
          <Chave
            ativa={som}
            rotulo={som ? 'Som ligado' : 'Som desligado'}
            aoTocar={() => {
              somRef.current = !som;
              setSom(!som);
            }}
          />
        </View>

        <Erro mensagem={erro} />
        {!lista && !erro ? <ActivityIndicator /> : null}

        {lista && verResumo ? <ResumoProducao itens={resumo} /> : null}

        {lista && !largo ? (
          <Pilulas
            opcoes={COLUNAS.map((c) => ({
              valor: c.coluna,
              rotulo: `${c.rotulo} (${contagem(c.coluna)})`,
            }))}
            valor={coluna}
            aoEscolher={setColuna}
          />
        ) : null}

        {lista ? (
          <View style={[estilos.colunas, { flexDirection: largo ? 'row' : 'column' }]}>
            {colunasVisiveis.map((c) => (
              <View key={c.coluna} style={[estilos.coluna, largo ? { flex: 1 } : null]}>
                {largo ? (
                  <ThemedText type="smallBold" themeColor="textSecondary" style={estilos.tituloColuna}>
                    {c.rotulo.toUpperCase()} · {contagem(c.coluna)}
                  </ThemedText>
                ) : null}
                {fila[c.coluna].map((p) => (
                  <CartaoCozinha
                    key={p.id}
                    pedido={p}
                    agora={agora}
                    feitos={feitos}
                    aoTocarItem={alternarItem}
                    aoAvancar={(status) => mudar(p, status)}
                  />
                ))}
                {contagem(c.coluna) === 0 ? (
                  <ThemedText themeColor="textSecondary" style={{ paddingVertical: Spacing.three }}>
                    {c.coluna === 'a_preparar'
                      ? 'Nada a produzir. Os pedidos pagos pelo app e os aceitos aparecem aqui na hora.'
                      : 'Nenhum pedido em produção.'}
                  </ThemedText>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Chave({ ativa, rotulo, aoTocar }: { ativa: boolean; rotulo: string; aoTocar: () => void }) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: ativa }}
      onPress={aoTocar}
      style={[
        estilos.chave,
        {
          borderColor: ativa ? tema.primary : tema.border,
          backgroundColor: ativa ? tema.primary : 'transparent',
        },
      ]}>
      <ThemedText type="small" style={{ color: ativa ? tema.onPrimary : tema.text }}>
        {rotulo}
      </ThemedText>
    </Pressable>
  );
}

function ResumoProducao({ itens }: { itens: ReturnType<typeof resumoProducao> }) {
  const tema = useTheme();
  return (
    <View style={[estilos.resumo, { borderColor: tema.border, backgroundColor: tema.backgroundElement }]}>
      <ThemedText type="smallBold">O que fazer agora (a produzir + em produção)</ThemedText>
      {itens.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nada para preparar.
        </ThemedText>
      ) : (
        <View style={estilos.resumoLista}>
          {itens.map((i) => (
            <View
              key={i.nome}
              style={[estilos.resumoItem, { borderColor: tema.border, backgroundColor: tema.background }]}>
              <ThemedText style={estilos.resumoQtd}>{i.quantidade}×</ThemedText>
              <View style={{ flexShrink: 1 }}>
                <ThemedText type="smallBold">{i.nome}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  em {i.pedidos} {i.pedidos === 1 ? 'pedido' : 'pedidos'}
                </ThemedText>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function CartaoCozinha({
  pedido,
  agora,
  feitos,
  aoTocarItem,
  aoAvancar,
}: {
  pedido: Pedido;
  agora: number;
  feitos: Set<string>;
  aoTocarItem: (chave: string) => void;
  aoAvancar: (status: StatusPedido) => void;
}) {
  const tema = useTheme();
  const espera = minutosDesde(pedido.criadoEm, agora);
  const nesteStatus = minutosDesde(pedido.statusDesde ?? pedido.criadoEm, agora);
  const nivel = urgencia(espera);
  const cor = COR_URGENCIA[nivel];
  const passo = passoDaCozinha(pedido);
  const total = pedido.itens.length;
  const riscados = pedido.itens.filter((_, n) => feitos.has(`${pedido.id}:${n}`)).length;

  return (
    <View
      style={[
        estilos.cartao,
        { borderColor: cor, backgroundColor: tema.background },
      ]}
      accessibilityLabel={`Pedido ${pedido.numero}, ${destino(pedido)}, há ${duracao(espera)}`}>
      <View style={[estilos.faixa, { backgroundColor: cor }]}>
        <ThemedText style={estilos.numero}>#{pedido.numero}</ThemedText>
        <ThemedText style={estilos.destino} numberOfLines={1}>
          {destino(pedido)}
        </ThemedText>
        <ThemedText style={estilos.tempo}>{duracao(espera)}</ThemedText>
      </View>

      <View style={{ gap: Spacing.two, padding: Spacing.three }}>
        <ThemedText type="small" themeColor="textSecondary">
          {pedido.status === 'aceito'
            ? `A produzir · ${duracao(nesteStatus)}`
            : `Em produção · ${duracao(nesteStatus)}`}
          {nivel === 'atrasado' ? ' · ATRASADO' : nivel === 'atencao' ? ' · atenção' : ''}
        </ThemedText>

        {pedido.itens.map((i, n) => {
          const chave = `${pedido.id}:${n}`;
          const feito = feitos.has(chave);
          return (
            <Pressable
              key={chave}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: feito }}
              accessibilityHint="Toque para riscar o item quando estiver feito"
              onPress={() => aoTocarItem(chave)}
              style={[estilos.item, { borderBottomColor: tema.border }]}>
              <ThemedText style={[estilos.itemQtd, feito && estilos.riscado]}>{i.quantidade}×</ThemedText>
              <View style={{ flex: 1, gap: Spacing.half }}>
                <ThemedText style={[estilos.itemNome, feito && estilos.riscado]}>{i.nome}</ThemedText>
                {i.adicionais ? (
                  <ThemedText type="small" style={feito ? estilos.riscado : undefined}>
                    + {i.adicionais}
                  </ThemedText>
                ) : null}
                {i.observacao ? <Destaque texto={i.observacao} /> : null}
              </View>
            </Pressable>
          );
        })}

        {pedido.observacao ? <Destaque texto={`Pedido: ${pedido.observacao}`} /> : null}

        {total > 1 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {riscados} de {total} itens feitos
          </ThemedText>
        ) : null}

        {passo ? <Botao titulo={passo.titulo} onPress={() => aoAvancar(passo.status)} /> : null}
      </View>
    </View>
  );
}

/** Observação do cliente: em destaque, para não passar batido. */
function Destaque({ texto }: { texto: string }) {
  return (
    <View style={estilos.destaque}>
      <ThemedText type="smallBold" style={{ color: '#7A4A00' }}>
        ⚠ {texto}
      </ThemedText>
    </View>
  );
}

const estilos = StyleSheet.create({
  rolagem: { padding: Spacing.three, gap: Spacing.three, flexGrow: 1 },
  topo: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  botoesTopo: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chave: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  colunas: { gap: Spacing.three, alignItems: 'flex-start' },
  coluna: { gap: Spacing.three, width: '100%', minWidth: 0 },
  tituloColuna: { letterSpacing: 1 },
  cartao: { borderWidth: 2, borderRadius: 14, overflow: 'hidden' },
  faixa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  numero: { color: '#ffffff', fontSize: 22, lineHeight: 28, fontWeight: 800 },
  destino: {
    color: '#ffffff',
    fontSize: 16,
    lineHeight: 22,
    fontWeight: 700,
    flex: 1,
  },
  tempo: { color: '#ffffff', fontSize: 20, lineHeight: 26, fontWeight: 800 },
  item: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'flex-start',
    paddingBottom: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemQtd: { fontSize: 20, lineHeight: 26, fontWeight: 800, minWidth: 36 },
  itemNome: { fontSize: 18, lineHeight: 24, fontWeight: 700 },
  riscado: { textDecorationLine: 'line-through', opacity: 0.45 },
  destaque: {
    backgroundColor: '#FFE8A3',
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  resumo: {
    borderWidth: 1,
    borderRadius: 14,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  resumoLista: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  resumoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  resumoQtd: { fontSize: 22, lineHeight: 28, fontWeight: 800 },
});
