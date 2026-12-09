import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CabecalhoLoja } from '@/components/cabecalho-loja';
import { CardapioCliente } from '@/components/cardapio-cliente';
import { ThemedText } from '@/components/themed-text';
import { Botao, Erro, Tela } from '@/components/ui';
import { api, type CardapioPublico, ErroApi } from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { formatarPreco } from '@/lib/formatar';

export default function LojaTela() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navegacao = useNavigation();
  const carrinho = useCarrinho();
  const [dados, setDados] = useState<CardapioPublico | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api<CardapioPublico>(`/lojas/${id}/cardapio`)
      .then((d) => {
        setDados(d);
        navegacao.setOptions({ title: d.restaurante.nome });
      })
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [id, navegacao]);

  if (!dados) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  const { restaurante } = dados;
  const podePedir = restaurante.aberto && restaurante.aceitaDelivery;
  const doCarrinho = carrinho.restauranteId === restaurante.id ? carrinho : null;

  return (
    <Tela>
      <CabecalhoLoja restaurante={restaurante}>
        <ThemedText type="small" themeColor="textSecondary">
          {restaurante.endereco}
          {podePedir ? ` · entrega ${restaurante.taxaEntregaCentavos ? formatarPreco(restaurante.taxaEntregaCentavos) : 'grátis'}` : ''}
        </ThemedText>
      </CabecalhoLoja>
      {!podePedir ? (
        <Erro mensagem={restaurante.aberto ? 'Este restaurante não está fazendo entregas.' : 'Fechado agora. Você pode ver o cardápio.'} />
      ) : null}
      <CardapioCliente cardapio={dados} aoAdicionar={(e) => carrinho.adicionar(restaurante.id, e)} />
      {doCarrinho && doCarrinho.quantidadeTotal > 0 ? (
        <Botao
          titulo={`Ver carrinho (${doCarrinho.quantidadeTotal}) · ${formatarPreco(doCarrinho.subtotalCentavos)}`}
          onPress={() => router.push('/carrinho')}
          desativado={!podePedir}
        />
      ) : null}
    </Tela>
  );
}
