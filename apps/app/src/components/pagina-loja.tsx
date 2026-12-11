import { router, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { BotaoAtalho } from '@/components/botao-atalho';
import { CabecalhoLoja } from '@/components/cabecalho-loja';
import { CardapioCliente } from '@/components/cardapio-cliente';
import { FalarComRestaurante } from '@/components/falar-com-restaurante';
import { resumoDaSelecao, type Selecao } from '@/components/escolher-item';
import { PedidosEmAndamento } from '@/components/pedidos-em-andamento';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { useSessao } from '@/lib/sessao';
import { api, type CardapioPublico, ErroApi, faixaDeTempo, resumoHorarios, textoTaxaEntrega } from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { useFidelidade } from '@/lib/fidelidade';
import { formatarPreco } from '@/lib/formatar';
import { useWhatsAppDaLoja } from '@/lib/whatsapp';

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
  const [selecao, setSelecao] = useState<Selecao>({});
  const fidelidade = useFidelidade(dados?.restaurante.id);
  useWhatsAppDaLoja(dados?.restaurante);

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
  const resumo = resumoDaSelecao(dados, selecao);
  const escolheu = resumo.quantidade > 0 || resumo.pendentes.length > 0;

  function salvarPedido() {
    for (const e of resumo.escolhas) carrinho.adicionar(r.id, e);
    setSelecao({});
    router.push('/carrinho');
  }

  const rodape = escolheu ? (
    <>
      {resumo.pendentes.length ? (
        <ThemedText type="small" style={{ textAlign: 'center' }}>
          Escolha as opções de {resumo.pendentes.join(', ')}.
        </ThemedText>
      ) : null}
      {resumo.quantidade ? (
        <ThemedText type="small" style={{ textAlign: 'center' }}>
          {resumo.quantidade} {resumo.quantidade === 1 ? 'item escolhido' : 'itens escolhidos'} ·{' '}
          {formatarPreco(resumo.totalCentavos)}
        </ThemedText>
      ) : null}
      <Botao
        titulo="Salvar pedido e ir ao carrinho"
        onPress={salvarPedido}
        desativado={resumo.quantidade === 0 || resumo.pendentes.length > 0}
      />
    </>
  ) : doCarrinho && doCarrinho.quantidadeTotal > 0 ? (
    <Botao
      titulo={`Ver carrinho (${doCarrinho.quantidadeTotal}) · ${formatarPreco(doCarrinho.subtotalCentavos)}`}
      onPress={() => router.push('/carrinho')}
    />
  ) : null;

  return (
    <Tela rodape={rodape}>
      <CabecalhoLoja restaurante={r}>
        <ThemedText type="small" themeColor="textSecondary">
          {r.endereco}
        </ThemedText>
      </CabecalhoLoja>
      <PedidosEmAndamento restauranteId={r.id} />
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
              {textoTaxaEntrega(r)}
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
      <FalarComRestaurante nome={r.nome} whatsapp={r.contatoWhatsapp ?? r.whatsapp} logoUrl={r.logoUrl} />
      {r.slug ? <BotaoAtalho slug={r.slug} nome={r.nome} /> : null}
      <ThemedText type="subtitle" style={{ marginTop: 8 }}>
        Cardápio
      </ThemedText>
      <CardapioCliente cardapio={dados} selecao={selecao} aoMudar={setSelecao} fidelidade={fidelidade} />
      {/* Pedidos que chegaram e ainda não foram avaliados: abaixo do cardápio. */}
      <PedidosEmAndamento restauranteId={r.id} parte="avaliar" />
      {usuario ? <Botao titulo="Meus pedidos" variante="secundario" onPress={() => router.push('/pedidos')} /> : null}
      {usuario ? (
        <Botao titulo="Minha fidelidade" variante="secundario" onPress={() => router.push('/fidelidade')} />
      ) : null}
    </Tela>
  );
}
