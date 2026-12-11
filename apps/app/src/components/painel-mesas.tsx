import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  ErroApi,
  type FormaRecebimento,
  type Mesa,
  ROTULO_FORMA_RECEBIMENTO,
  ROTULO_SITUACAO_MESA,
  ROTULO_STATUS,
  type SituacaoMesa,
} from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';

const ORDEM: SituacaoMesa[] = ['pediu_conta', 'em_andamento', 'ocupada', 'livre'];

/** Azul das mesas ocupadas (consumindo, nada em preparo): o mesmo nos dois temas. */
const AZUL = '#3B82F6';

const FORMAS: { valor: FormaRecebimento; rotulo: string }[] = (['dinheiro', 'debito', 'credito', 'pix'] as const).map(
  (f) => ({ valor: f, rotulo: ROTULO_FORMA_RECEBIMENTO[f] }),
);

/** Há quanto tempo a mesa está aberta: "25 min" ou "1 h 10 min". */
function tempoAberta(desde: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(desde).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/**
 * Painel de todas as mesas, dentro de Pedidos: a situação de cada uma (livre, pedido em andamento, ocupada,
 * pediu a conta). Ao tocar numa mesa, o atendente vê a comanda, lança um pedido e fecha a mesa.
 */
export function PainelMesas({
  mesas,
  token,
  cardapioManual,
  aoMudar,
}: {
  mesas: Mesa[];
  token: string;
  /** Cardápio manual: o garçom lança os pedidos (com o digital, também pode, se o cliente pedir a ele). */
  cardapioManual: boolean;
  aoMudar: () => void;
}) {
  const tema = useTheme();
  const [aberta, setAberta] = useState<string | null>(null);
  const cor: Record<SituacaoMesa, string> = {
    livre: tema.success,
    em_andamento: tema.primary,
    ocupada: AZUL,
    pediu_conta: tema.danger,
  };
  const contagem = Object.fromEntries(ORDEM.map((s) => [s, mesas.filter((m) => m.situacao === s).length])) as Record<
    SituacaoMesa,
    number
  >;
  const escolhida = mesas.find((m) => m.id === aberta) ?? null;

  if (mesas.length === 0) {
    return (
      <Cartao>
        <ThemedText type="small" themeColor="textSecondary">
          Nenhuma mesa cadastrada. Crie as mesas em Mesas e QR Code.
        </ThemedText>
        <Botao titulo="Cadastrar mesas" variante="secundario" onPress={() => router.push('/restaurante/mesas')} />
      </Cartao>
    );
  }

  return (
    <View style={{ gap: Spacing.three }}>
      <View style={estilos.legenda}>
        {ORDEM.map((s) => (
          <View key={s} style={estilos.itemLegenda}>
            <View style={[estilos.bolinha, { backgroundColor: cor[s] }]} />
            <ThemedText type="small">
              {ROTULO_SITUACAO_MESA[s]} ({contagem[s]})
            </ThemedText>
          </View>
        ))}
      </View>

      <View style={estilos.grade}>
        {mesas.map((m) => {
          const selecionada = m.id === aberta;
          return (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`Mesa ${m.numero}: ${ROTULO_SITUACAO_MESA[m.situacao]}`}
              accessibilityState={{ selected: selecionada }}
              onPress={() => setAberta(selecionada ? null : m.id)}
              style={[
                estilos.mesa,
                {
                  borderColor: cor[m.situacao],
                  borderWidth: selecionada ? 3 : 1.5,
                  backgroundColor: tema.background,
                },
              ]}>
              <View style={[estilos.faixa, { backgroundColor: cor[m.situacao] }]} />
              <ThemedText type="smallBold" numberOfLines={1}>
                Mesa {m.numero}
              </ThemedText>
              <ThemedText type="small" style={{ color: cor[m.situacao], fontWeight: 700 }} numberOfLines={1}>
                {ROTULO_SITUACAO_MESA[m.situacao]}
              </ThemedText>
              <ThemedText type="small" numberOfLines={1}>
                {m.conta ? formatarPreco(m.conta.totalCentavos) : '—'}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {m.conta ? tempoAberta(m.conta.abertaEm) : ' '}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      {escolhida ? (
        <DetalheMesa
          key={escolhida.id}
          mesa={escolhida}
          token={token}
          cor={cor[escolhida.situacao]}
          cardapioManual={cardapioManual}
          aoMudar={aoMudar}
          aoFechar={() => setAberta(null)}
        />
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Toque numa mesa para ver a comanda, lançar um pedido ou fechar a mesa.
        </ThemedText>
      )}
    </View>
  );
}

function DetalheMesa({
  mesa,
  token,
  cor,
  cardapioManual,
  aoMudar,
  aoFechar,
}: {
  mesa: Mesa;
  token: string;
  cor: string;
  cardapioManual: boolean;
  aoMudar: () => void;
  aoFechar: () => void;
}) {
  const tema = useTheme();
  const [forma, setForma] = useState<FormaRecebimento | null>(mesa.conta?.formaPreferida ?? null);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const conta = mesa.conta;
  const emAndamento = conta?.pedidos.filter((p) => !['servido', 'cancelado', 'recusado'].includes(p.status)) ?? [];

  async function fecharMesa() {
    if (!forma) return;
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`, { metodo: 'POST', token, corpo: { forma } });
      aoFechar();
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
      setConfirmando(false);
    }
  }

  return (
    <Cartao>
      <View style={estilos.topo}>
        <ThemedText type="subtitle" style={{ flex: 1, fontSize: 22, lineHeight: 28 }}>
          Mesa {mesa.numero}
        </ThemedText>
        <ThemedText type="smallBold" style={{ color: cor }}>
          {ROTULO_SITUACAO_MESA[mesa.situacao]}
        </ThemedText>
      </View>

      <Botao
        titulo="Lançar pedido nesta mesa"
        variante={cardapioManual ? 'primario' : 'secundario'}
        onPress={() =>
          router.push({ pathname: '/restaurante/lancar-pedido', params: { mesaId: mesa.id, numero: mesa.numero } })
        }
      />

      {!conta ? (
        <ThemedText type="small" themeColor="textSecondary">
          Mesa livre, sem comanda aberta.
        </ThemedText>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            Aberta há {tempoAberta(conta.abertaEm)} · {conta.pedidos.length}{' '}
            {conta.pedidos.length === 1 ? 'pedido' : 'pedidos'}
          </ThemedText>
          {conta.itens.map((i, n) => (
            <View key={n} style={estilos.topo}>
              <ThemedText type="small" style={{ flex: 1 }}>
                {i.quantidade}× {i.nome}
                {i.adicionais ? ` (${i.adicionais})` : ''}
              </ThemedText>
              <ThemedText type="small">{formatarPreco(i.totalCentavos)}</ThemedText>
            </View>
          ))}
          <View style={[estilos.topo, { borderTopWidth: 1, borderColor: tema.border, paddingTop: Spacing.two }]}>
            <ThemedText type="smallBold" style={{ flex: 1 }}>
              Total
            </ThemedText>
            <ThemedText type="smallBold">{formatarPreco(conta.totalCentavos)}</ThemedText>
          </View>

          {emAndamento.map((p) => (
            <ThemedText key={p.id} type="small" style={{ color: tema.primary }}>
              #{p.numero}
              {p.nomeCliente ? ` (${p.nomeCliente})` : ''} · {ROTULO_STATUS[p.status]}
            </ThemedText>
          ))}

          {conta.fechamentoPedidoEm ? (
            <ThemedText type="smallBold" style={{ color: tema.danger }}>
              O cliente pediu a conta
              {conta.formaPreferida ? ` (vai pagar com ${ROTULO_FORMA_RECEBIMENTO[conta.formaPreferida]})` : ''}.
            </ThemedText>
          ) : null}

          <ThemedText type="smallBold" style={{ marginTop: Spacing.two }}>
            Fechar a mesa
          </ThemedText>
          {emAndamento.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Antes de fechar, marque como servidos (ou cancele) os pedidos em andamento desta mesa.
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            Como a mesa pagou?
          </ThemedText>
          <Pilulas opcoes={FORMAS} valor={forma} desativado={ocupado} aoEscolher={setForma} />
          {confirmando ? (
            <View style={{ gap: Spacing.one }}>
              <ThemedText type="small">
                Fechar a Mesa {mesa.numero} com {formatarPreco(conta.totalCentavos)} pagos em{' '}
                {forma ? ROTULO_FORMA_RECEBIMENTO[forma] : ''}? A mesa fica livre de novo.
              </ThemedText>
              <View style={estilos.topo}>
                <View style={{ flex: 1 }}>
                  <Botao
                    titulo="Voltar"
                    variante="secundario"
                    desativado={ocupado}
                    onPress={() => setConfirmando(false)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Sim, fechar mesa" carregando={ocupado} onPress={fecharMesa} />
                </View>
              </View>
            </View>
          ) : (
            <Botao
              titulo="Fechar mesa"
              desativado={!forma || ocupado}
              onPress={() => {
                setErro(null);
                setConfirmando(true);
              }}
            />
          )}
        </>
      )}
      <Erro mensagem={erro} />
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  topo: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  legenda: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three },
  itemLegenda: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  bolinha: { width: 10, height: 10, borderRadius: 5 },
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  mesa: {
    width: '31%',
    minWidth: 96,
    flexGrow: 1,
    maxWidth: '32%',
    borderRadius: 12,
    padding: Spacing.two,
    paddingTop: Spacing.three,
    gap: 2,
    overflow: 'hidden',
  },
  faixa: { position: 'absolute', top: 0, left: 0, right: 0, height: 6 },
});
