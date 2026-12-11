import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CardapioCliente } from '@/components/cardapio-cliente';
import { resumoDaSelecao, type Selecao } from '@/components/escolher-item';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { api, type CardapioPublico, ErroApi, type MeuRestaurante } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

/**
 * O garçom ou o atendente lança o pedido que anotou na mesa (cardápio manual, ou o cliente que preferiu pedir
 * ao garçom). O pedido entra na comanda da mesa e vai para a cozinha como os pedidos feitos pelo QR Code.
 */
export default function LancarPedidoTela() {
  const { token } = useExigirLogin();
  const navegacao = useNavigation();
  const { mesaId, numero } = useLocalSearchParams<{ mesaId: string; numero?: string }>();
  const [cardapio, setCardapio] = useState<CardapioPublico | null>(null);
  const [selecao, setSelecao] = useState<Selecao>({});
  const [nome, setNome] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (numero) navegacao.setOptions({ title: `Lançar pedido · Mesa ${numero}` });
  }, [navegacao, numero]);

  useEffect(() => {
    if (!token) return;
    api<MeuRestaurante>('/restaurantes/meu', { token })
      .then((r) => api<CardapioPublico>(`/lojas/${r.id}/cardapio`))
      .then(setCardapio)
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [token]);

  const resumo = cardapio ? resumoDaSelecao(cardapio, selecao) : null;

  async function lancar() {
    if (!resumo) return;
    setErro(null);
    setEnviando(true);
    try {
      await api(`/restaurantes/meu/mesas/${mesaId}/pedidos`, {
        metodo: 'POST',
        token,
        corpo: {
          nome: nome.trim() || undefined,
          observacao: observacao.trim() || undefined,
          itens: resumo.escolhas.map((e) => ({ itemId: e.itemId, quantidade: e.quantidade, adicionais: e.adicionais })),
        },
      });
      router.back();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  if (!cardapio) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  const rodape =
    resumo && (resumo.quantidade > 0 || resumo.pendentes.length > 0) ? (
      <>
        {resumo.pendentes.length ? (
          <ThemedText type="small" style={{ textAlign: 'center' }}>
            Escolha as opções de {resumo.pendentes.join(', ')}.
          </ThemedText>
        ) : null}
        <Erro mensagem={erro} />
        <Botao
          titulo={`Lançar pedido · ${formatarPreco(resumo.totalCentavos)}`}
          carregando={enviando}
          desativado={resumo.quantidade === 0 || resumo.pendentes.length > 0}
          onPress={lancar}
        />
      </>
    ) : null;

  return (
    <Tela rodape={rodape}>
      <ThemedText type="subtitle">Mesa {numero}</ThemedText>
      <ThemedText themeColor="textSecondary">
        Marque o que a mesa pediu. O pedido vai para a cozinha e entra na comanda da mesa.
      </ThemedText>
      <Cartao>
        <Campo rotulo="Nome do cliente (opcional)" placeholder="Ex.: João" value={nome} onChangeText={setNome} />
        <Campo
          rotulo="Observação (opcional)"
          placeholder="Ex.: sem cebola"
          value={observacao}
          onChangeText={setObservacao}
        />
      </Cartao>
      <CardapioCliente cardapio={cardapio} selecao={selecao} aoMudar={setSelecao} />
      {!resumo || resumo.quantidade === 0 ? <Erro mensagem={erro} /> : null}
    </Tela>
  );
}
