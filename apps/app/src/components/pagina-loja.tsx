import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CabecalhoLoja } from '@/components/cabecalho-loja';
import { CardapioCliente } from '@/components/cardapio-cliente';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { useSessao } from '@/lib/sessao';
import { api, type CardapioPublico, ErroApi, faixaDeTempo, resumoHorarios } from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { formatarPreco } from '@/lib/formatar';

/**
 * Página do restaurante para o cliente final: é o que abre pelo link que o restaurante
 * divulga no WhatsApp e no Instagram (/r/<slug>).
 */
export function PaginaLoja({ caminho }: { caminho: string }) {
  const navegacao = useNavigation();
  const carrinho = useCarrinho();
  const { usuario } = useSessao();
  const [dados, setDados] = useState<CardapioPublico | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    api<CardapioPublico>(caminho)
      .then((d) => {
        setDados(d);
        navegacao.setOptions({ title: d.restaurante.nome });
      })
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [caminho, navegacao]);

  if (!dados) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  const { restaurante: r } = dados;
  const podePedir = r.aberto && (r.aceitaDelivery || r.aceitaRetirada);
  const doCarrinho = carrinho.restauranteId === r.id ? carrinho : null;

  return (
    <Tela>
      <CabecalhoLoja restaurante={r}>
        <ThemedText type="small" themeColor="textSecondary">
          {r.endereco}
        </ThemedText>
      </CabecalhoLoja>
      {r.descricao ? <ThemedText type="small">{r.descricao}</ThemedText> : null}
      {r.horarios?.length ? (
        <Cartao>
          <ThemedText type="smallBold">Horário de atendimento</ThemedText>
          {resumoHorarios(r.horarios).map((l) => (
            <ThemedText key={l} type="small">
              {l}
            </ThemedText>
          ))}
        </Cartao>
      ) : null}
      {r.aberto ? (
        <>
          {r.aceitaDelivery ? (
            <ThemedText type="small">
              Entrega: {faixaDeTempo(r.tempoEntrega)} ·{' '}
              {r.taxaEntregaCentavos ? formatarPreco(r.taxaEntregaCentavos) : 'grátis'}
            </ThemedText>
          ) : null}
          {r.aceitaRetirada ? (
            <ThemedText type="small">Retirada na loja: {faixaDeTempo(r.tempoRetirada)} · sem taxa</ThemedText>
          ) : null}
          {!podePedir ? <Erro mensagem="Este restaurante não está recebendo pedidos pelo link agora." /> : null}
        </>
      ) : (
        <Erro mensagem="Fechado agora. Você pode ver o cardápio." />
      )}
      <CardapioCliente cardapio={dados} aoAdicionar={(e) => carrinho.adicionar(r.id, e)} />
      {doCarrinho && doCarrinho.quantidadeTotal > 0 ? (
        <Botao
          titulo={`Ver carrinho (${doCarrinho.quantidadeTotal}) · ${formatarPreco(doCarrinho.subtotalCentavos)}`}
          onPress={() => router.push('/carrinho')}
          desativado={!podePedir}
        />
      ) : null}
      {usuario ? <Botao titulo="Meus pedidos" variante="secundario" onPress={() => router.push('/pedidos')} /> : null}
    </Tela>
  );
}
