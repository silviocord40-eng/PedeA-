import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { CardapioCliente } from '@/components/cardapio-cliente';
import { type Escolha, resumoDaSelecao, type Selecao } from '@/components/escolher-item';
import { CabecalhoLoja } from '@/components/cabecalho-loja';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type CardapioPublico, type ContaMesa, ErroApi, type Loja, ROTULO_STATUS } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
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

  const carregarConta = useCallback(async () => {
    try {
      setPagina(await api<PaginaMesa>(`/mesas/${codigo}`));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [codigo]);

  useEffect(() => {
    api<PaginaMesa>(`/mesas/${codigo}`)
      .then(async (p) => {
        setPagina(p);
        navegacao.setOptions({
          title: `${p.restaurante.nome} · Mesa ${p.mesa.numero}`,
        });
        setCardapio(await api<CardapioPublico>(`/lojas/${p.restaurante.id}/cardapio`));
      })
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [codigo, navegacao]);
  useIntervalo(carregarConta, 10000, !!pagina?.conta);

  const total = useMemo(() => linhas.reduce((s, l) => s + l.precoUnitarioCentavos * l.quantidade, 0), [linhas]);

  async function enviar() {
    setErro(null);
    setAviso(null);
    setEnviando(true);
    try {
      await api(`/mesas/${codigo}/pedidos`, {
        metodo: 'POST',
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

  const resumo = cardapio ? resumoDaSelecao(cardapio, selecao) : null;
  const rodape =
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
          Mesa {pagina.mesa.numero} · peça por aqui e pague no caixa ou na maquininha.
        </ThemedText>
      </CabecalhoLoja>
      {!pagina.restaurante.aberto ? <Erro mensagem="O restaurante não está recebendo pedidos agora." /> : null}

      {pagina.conta ? (
        <Cartao>
          <ThemedText type="smallBold">Conta da mesa: {formatarPreco(pagina.conta.totalCentavos)}</ThemedText>
          {pagina.conta.pedidos.map((p) => (
            <View key={p.id}>
              <ThemedText type="small">
                #{p.numero}
                {p.nomeCliente ? ` (${p.nomeCliente})` : ''} · {ROTULO_STATUS[p.status]}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {p.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}
              </ThemedText>
            </View>
          ))}
          <ThemedText type="small" themeColor="textSecondary">
            Para pagar, chame o garçom ou vá ao caixa.
          </ThemedText>
        </Cartao>
      ) : null}

      {cardapio ? (
        <CardapioCliente cardapio={cardapio} selecao={selecao} aoMudar={setSelecao} />
      ) : (
        <ActivityIndicator />
      )}

      {linhas.length > 0 ? (
        <Cartao>
          <ThemedText type="smallBold">Seu pedido</ThemedText>
          {linhas.map((l) => (
            <View key={l.chave} style={{ flexDirection: 'row', gap: Spacing.two }}>
              <ThemedText type="small" style={{ flex: 1 }}>
                {l.quantidade}× {l.nome}
                {l.adicionaisTexto ? ` (${l.adicionaisTexto})` : ''}
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remover ${l.nome}`}
                onPress={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))}>
                <ThemedText type="small" style={{ color: tema.primary }}>
                  Remover
                </ThemedText>
              </Pressable>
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
            desativado={!pagina.restaurante.aberto}
            onPress={enviar}
          />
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
