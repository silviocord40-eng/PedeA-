import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { AtivarAvisos } from '@/components/ativar-avisos';
import { CardapioCliente } from '@/components/cardapio-cliente';
import { type Escolha, resumoDaSelecao, type Selecao } from '@/components/escolher-item';
import { CabecalhoLoja } from '@/components/cabecalho-loja';
import { Quantidade } from '@/components/quantidade';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type CardapioPublico,
  type ContaMesa,
  ErroApi,
  type FormaRecebimento,
  type Loja,
  ROTULO_FORMA_RECEBIMENTO,
  ROTULO_STATUS,
} from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useAvisoDeStatus } from '@/lib/use-aviso-de-status';
import { useSessao } from '@/lib/sessao';
import { useIntervalo } from '@/lib/use-intervalo';
import { useWhatsAppDaLoja } from '@/lib/whatsapp';

interface PaginaMesa {
  restaurante: Loja;
  mesa: { numero: string };
  conta: ContaMesa | null;
}

/** Página aberta pelo QR Code da mesa: cardápio e pedido sem login; paga no caixa ou na maquininha. */
export default function MesaTela() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const navegacao = useNavigation();
  const tema = useTheme();
  const sessao = useSessao();
  const [pagina, setPagina] = useState<PaginaMesa | null>(null);
  const [cardapio, setCardapio] = useState<CardapioPublico | null>(null);
  useWhatsAppDaLoja(cardapio?.restaurante);
  const [linhas, setLinhas] = useState<(Escolha & { chave: number })[]>([]);
  const [selecao, setSelecao] = useState<Selecao>({});
  const [nome, setNome] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  /** O cliente tocou em "Cancelar pedido" e falta confirmar. */
  const [cancelando, setCancelando] = useState(false);
  /** A mesa já teve comanda nesta visita: quando ela some, é porque foi paga e fechada. */
  const [teveConta, setTeveConta] = useState(false);

  const carregarConta = useCallback(async () => {
    try {
      const p = await api<PaginaMesa>(`/mesas/${codigo}`);
      if (p.conta) setTeveConta(true);
      setPagina(p);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [codigo]);

  useEffect(() => {
    api<PaginaMesa>(`/mesas/${codigo}`)
      .then(async (p) => {
        setPagina(p);
        if (p.conta) setTeveConta(true);
        navegacao.setOptions({
          title: `${p.restaurante.nome} · Mesa ${p.mesa.numero}`,
        });
        setCardapio(await api<CardapioPublico>(`/lojas/${p.restaurante.id}/cardapio`));
      })
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [codigo, navegacao]);
  useIntervalo(carregarConta, 10000, !!pagina?.conta);
  // Quem pede na mesa não tem conta nem push: a página avisa quando o pedido fica pronto.
  useAvisoDeStatus(pagina?.conta?.pedidos, { semPush: true });

  const total = useMemo(() => linhas.reduce((s, l) => s + l.precoUnitarioCentavos * l.quantidade, 0), [linhas]);

  async function enviar() {
    setErro(null);
    setAviso(null);
    setEnviando(true);
    try {
      await api(`/mesas/${codigo}/pedidos`, {
        metodo: 'POST',
        // Logado no app: o pedido entra em Meus pedidos. Sem login, pede do mesmo jeito.
        token: sessao.token,
        corpo: {
          nome: nome || undefined,
          observacao: observacao || undefined,
          itens: linhas.map((l) => ({
            itemId: l.itemId,
            quantidade: l.quantidade,
            adicionais: l.adicionais,
          })),
        },
      });
      setLinhas([]);
      setObservacao('');
      setAviso('Pedido enviado para a cozinha!');
      await carregarConta();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  if (!pagina) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  // Cardápio manual: o cliente consulta o cardápio e a comanda, e faz o pedido com o garçom.
  const manual = pagina.restaurante.cardapioMesa === 'manual';
  // A loja passou a trabalhar somente com delivery: o QR Code mostra o cardápio e leva ao link de pedidos.
  const semMesas = pagina.restaurante.atendeMesas === false;
  const soLeitura = manual || semMesas;
  const resumo = cardapio ? resumoDaSelecao(cardapio, selecao) : null;
  const rodape =
    !soLeitura &&
    resumo && (resumo.quantidade > 0 || resumo.pendentes.length > 0) ? (
      <>
        {resumo.pendentes.length ? (
          <ThemedText type="small" style={{ textAlign: 'center' }}>
            Escolha as opções de {resumo.pendentes.join(', ')}.
          </ThemedText>
        ) : null}
        <Botao
          titulo={`Adicionar ao pedido · ${formatarPreco(resumo.totalCentavos)}`}
          desativado={resumo.quantidade === 0 || resumo.pendentes.length > 0}
          onPress={() => {
            setAviso(null);
            setCancelando(false);
            const agora = Date.now();
            setLinhas((ls) => [...ls, ...resumo.escolhas.map((e, i) => ({ ...e, chave: agora + i }))]);
            setSelecao({});
          }}
        />
      </>
    ) : null;

  return (
    <Tela rodape={rodape}>
      <CabecalhoLoja restaurante={pagina.restaurante}>
        <ThemedText themeColor="textSecondary">
          {semMesas
            ? 'Veja o cardápio e faça o seu pedido pelo link do restaurante.'
            : manual
            ? `Mesa ${pagina.mesa.numero} · veja o cardápio e faça o pedido com o garçom. Pague no caixa ou na maquininha.`
            : `Mesa ${pagina.mesa.numero} · peça por aqui e pague no caixa ou na maquininha.`}
        </ThemedText>
      </CabecalhoLoja>
      {semMesas ? (
        <Cartao>
          <ThemedText type="smallBold">O restaurante não está atendendo nas mesas no momento</ThemedText>
          <Botao
            titulo="Pedir pelo link do restaurante"
            onPress={() => router.replace({ pathname: '/r/[slug]', params: { slug: pagina.restaurante.slug } })}
          />
        </Cartao>
      ) : manual ? (
        <Cartao>
          <ThemedText type="smallBold">Chame o garçom para fazer o seu pedido</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Aqui você consulta o cardápio e acompanha a sua comanda.
          </ThemedText>
        </Cartao>
      ) : !pagina.restaurante.aberto ? (
        <Erro mensagem="O restaurante não está recebendo pedidos agora." />
      ) : null}

      {pagina.conta?.pedidos.some((p) => !['servido', 'cancelado', 'recusado'].includes(p.status)) ? (
        <AtivarAvisos texto="Quer ser avisado quando o seu pedido ficar pronto?" />
      ) : null}
      {pagina.conta ? (
        <ComandaDaMesa
          conta={pagina.conta}
          codigo={codigo}
          aoMudar={(p) => {
            setPagina(p);
            setAviso(null);
          }}
        />
      ) : teveConta ? (
        <Cartao>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            Comanda fechada. Obrigado pela visita!
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {semMesas
              ? 'Volte sempre.'
              : manual
              ? 'Se quiser pedir mais alguma coisa, é só chamar o garçom.'
              : 'Se quiser pedir mais alguma coisa, é só escolher no cardápio abaixo.'}
          </ThemedText>
        </Cartao>
      ) : null}

      {cardapio ? (
        <CardapioCliente cardapio={cardapio} selecao={selecao} aoMudar={setSelecao} soLeitura={soLeitura} />
      ) : (
        <ActivityIndicator />
      )}

      {!soLeitura && linhas.length > 0 ? (
        <Cartao>
          <ThemedText type="smallBold">Seu pedido</ThemedText>
          {linhas.map((l) => (
            <View key={l.chave} style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <ThemedText type="small">{l.nome}</ThemedText>
                {l.adicionaisTexto ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {l.adicionaisTexto}
                  </ThemedText>
                ) : null}
                <Quantidade
                  nome={l.nome}
                  quantidade={l.quantidade}
                  aoMudar={(q) =>
                    setLinhas((ls) =>
                      q <= 0
                        ? ls.filter((x) => x.chave !== l.chave)
                        : ls.map((x) => (x.chave === l.chave ? { ...x, quantidade: Math.min(50, q) } : x)),
                    )
                  }
                />
              </View>
              <ThemedText type="small">{formatarPreco(l.precoUnitarioCentavos * l.quantidade)}</ThemedText>
            </View>
          ))}
          <Campo
            rotulo="Seu nome (opcional)"
            placeholder="Para o garçom saber de quem é"
            value={nome}
            onChangeText={setNome}
          />
          <Campo rotulo="Observação (opcional)" value={observacao} onChangeText={setObservacao} />
          <Botao
            titulo={`Enviar pedido · ${formatarPreco(total)}`}
            carregando={enviando}
            desativado={!pagina.restaurante.aberto || cancelando}
            onPress={enviar}
          />
          {cancelando ? (
            <View style={{ gap: Spacing.two }}>
              <ThemedText type="small" style={{ textAlign: 'center' }}>
                Cancelar o pedido? Os itens escolhidos saem do pedido e nada é enviado para a cozinha.
              </ThemedText>
              <Botao
                titulo="Sim, cancelar o pedido"
                variante="secundario"
                onPress={() => {
                  setLinhas([]);
                  setObservacao('');
                  setCancelando(false);
                  setAviso('Pedido cancelado. Nada foi enviado para a cozinha.');
                }}
              />
              <Botao titulo="Não, continuar pedindo" variante="secundario" onPress={() => setCancelando(false)} />
            </View>
          ) : (
            <Botao
              titulo="Cancelar pedido"
              variante="secundario"
              desativado={enviando}
              onPress={() => setCancelando(true)}
            />
          )}
        </Cartao>
      ) : null}
      {aviso ? (
        <ThemedText type="smallBold" style={{ color: tema.success }}>
          {aviso}
        </ThemedText>
      ) : null}
      <Erro mensagem={erro} />
    </Tela>
  );
}

const FORMAS: { valor: FormaRecebimento; rotulo: string }[] = (['pix', 'debito', 'credito', 'dinheiro'] as const).map(
  (f) => ({ valor: f, rotulo: ROTULO_FORMA_RECEBIMENTO[f] }),
);

/**
 * A comanda da mesa: tudo o que foi consumido, com quantidade e preço, e o botão para pedir o fechamento.
 * O pagamento é no caixa ou na maquininha do garçom; o garçom da mesa e o caixa são avisados na hora.
 */
function ComandaDaMesa({
  conta,
  codigo,
  aoMudar,
}: {
  conta: ContaMesa;
  codigo: string;
  aoMudar: (p: PaginaMesa) => void;
}) {
  const tema = useTheme();
  const [fechando, setFechando] = useState(false);
  const [forma, setForma] = useState<FormaRecebimento | null>(null);
  const [verPedidos, setVerPedidos] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const emAndamento = conta.pedidos.filter((p) => !['servido', 'cancelado', 'recusado'].includes(p.status)).length;

  async function pedirFechamento() {
    setErro(null);
    setEnviando(true);
    try {
      aoMudar(
        await api<PaginaMesa>(`/mesas/${codigo}/fechar-comanda`, { metodo: 'POST', corpo: forma ? { forma } : {} }),
      );
      setFechando(false);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Sua comanda</ThemedText>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <ThemedText type="small" themeColor="textSecondary" style={{ width: 32 }}>
          Qtd.
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
          Item
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={{ width: 76, textAlign: 'right' }}>
          Unitário
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={{ width: 84, textAlign: 'right' }}>
          Total
        </ThemedText>
      </View>
      {conta.itens.map((i, n) => (
        <View key={n} style={{ flexDirection: 'row', gap: Spacing.two }}>
          <ThemedText type="small" style={{ width: 32 }}>
            {i.quantidade}×
          </ThemedText>
          <ThemedText type="small" style={{ flex: 1 }}>
            {i.nome}
            {i.adicionais ? ` (${i.adicionais})` : ''}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={{ width: 76, textAlign: 'right' }}>
            {formatarPreco(i.precoUnitarioCentavos)}
          </ThemedText>
          <ThemedText type="small" style={{ width: 84, textAlign: 'right' }}>
            {formatarPreco(i.totalCentavos)}
          </ThemedText>
        </View>
      ))}
      <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: tema.border, paddingTop: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          Total
        </ThemedText>
        <ThemedText type="smallBold">{formatarPreco(conta.totalCentavos)}</ThemedText>
      </View>

      <Pressable accessibilityRole="button" onPress={() => setVerPedidos(!verPedidos)}>
        <ThemedText type="small" style={{ color: tema.primary }}>
          {verPedidos ? 'Esconder os pedidos' : `Ver os ${conta.pedidos.length} pedidos e o andamento`}
        </ThemedText>
      </Pressable>
      {verPedidos
        ? conta.pedidos.map((p) => (
            <View key={p.id}>
              <ThemedText type="small">
                #{p.numero}
                {p.nomeCliente ? ` (${p.nomeCliente})` : ''} · {ROTULO_STATUS[p.status]} ·{' '}
                {formatarPreco(p.totalCentavos)}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {p.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}
              </ThemedText>
            </View>
          ))
        : null}

      {conta.fechamentoPedidoEm ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            Pedido de fechamento enviado!
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            O garçom da mesa e o caixa já foram avisados que você quer pagar
            {conta.formaPreferida ? ` com ${ROTULO_FORMA_RECEBIMENTO[conta.formaPreferida]}` : ''}. O garçom traz a
            maquininha, ou você paga no caixa.
          </ThemedText>
        </View>
      ) : fechando ? (
        <>
          <ThemedText type="small">Como você vai pagar? (opcional)</ThemedText>
          <Pilulas opcoes={FORMAS} valor={forma} aoEscolher={setForma} desativado={enviando} />
          {emAndamento > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {emAndamento === 1 ? 'Ainda há 1 pedido' : `Ainda há ${emAndamento} pedidos`} a caminho da mesa. Ele entra na
              comanda do mesmo jeito.
            </ThemedText>
          ) : null}
          <Erro mensagem={erro} />
          <Botao
            titulo={`Pedir para fechar · ${formatarPreco(conta.totalCentavos)}`}
            carregando={enviando}
            onPress={pedirFechamento}
          />
          <Botao titulo="Voltar" variante="secundario" desativado={enviando} onPress={() => setFechando(false)} />
        </>
      ) : (
        <Botao titulo="Fechar comanda" onPress={() => setFechando(true)} />
      )}
    </Cartao>
  );
}
