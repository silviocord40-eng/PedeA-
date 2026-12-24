import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CardapioCliente } from '@/components/cardapio-cliente';
import { resumoDaSelecao, type Selecao } from '@/components/escolher-item';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { api, type CardapioPublico, ErroApi, type MeuRestaurante, type Pedido } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Destino = 'cozinha' | 'entregue';

const DESTINOS: { valor: Destino; rotulo: string }[] = [
  { valor: 'cozinha', rotulo: 'Mandar para a cozinha' },
  { valor: 'entregue', rotulo: 'Cliente já levou' },
];

/**
 * Balcão e delivery: a equipe lança a venda de quem pede na loja, sem mesa. A comanda aparece no Caixa para
 * receber, e a venda entra nos relatórios como Balcão.
 */
export default function VendaBalcaoTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [cardapio, setCardapio] = useState<CardapioPublico | null>(null);
  const [temCaixa, setTemCaixa] = useState(false);
  const [selecao, setSelecao] = useState<Selecao>({});
  const [destino, setDestino] = useState<Destino>('cozinha');
  const [nome, setNome] = useState('');
  const [observacao, setObservacao] = useState('');
  const [lancada, setLancada] = useState<Pedido | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!token) return;
    api<MeuRestaurante>('/restaurantes/meu', { token })
      .then((r) => {
        setTemCaixa(r.acesso.areas.includes('caixa'));
        return api<CardapioPublico>(`/lojas/${r.id}/cardapio`);
      })
      .then(setCardapio)
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [token]);

  const resumo = cardapio ? resumoDaSelecao(cardapio, selecao) : null;

  async function lancar() {
    if (!resumo) return;
    setErro(null);
    setEnviando(true);
    try {
      const venda = await api<Pedido>('/restaurantes/meu/balcao/pedidos', {
        metodo: 'POST',
        token,
        corpo: {
          nome: nome.trim() || undefined,
          observacao: observacao.trim() || undefined,
          entregue: destino === 'entregue',
          itens: resumo.escolhas.map((e) => ({ itemId: e.itemId, quantidade: e.quantidade, adicionais: e.adicionais })),
        },
      });
      setLancada(venda);
      setSelecao({});
      setNome('');
      setObservacao('');
      setDestino('cozinha');
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  if (!cardapio) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  if (lancada) {
    return (
      <Tela>
        <Cartao>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            Venda lançada!{lancada.comanda ? ` Comanda ${lancada.comanda.numero}` : ''}
          </ThemedText>
          <ThemedText type="subtitle">{formatarPreco(lancada.totalCentavos)}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {lancada.status === 'entregue' ? '' : 'O pedido foi para a cozinha. '}A comanda está no Caixa para receber o
            pagamento.
          </ThemedText>
          {temCaixa ? <Botao titulo="Receber no Caixa" onPress={() => router.replace('/restaurante/caixa')} /> : null}
          <Botao
            titulo="Lançar outra venda"
            variante={temCaixa ? 'secundario' : 'primario'}
            onPress={() => setLancada(null)}
          />
        </Cartao>
      </Tela>
    );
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
          titulo={`Lançar venda · ${formatarPreco(resumo.totalCentavos)}`}
          carregando={enviando}
          desativado={resumo.quantidade === 0 || resumo.pendentes.length > 0}
          onPress={lancar}
        />
      </>
    ) : null;

  return (
    <Tela rodape={rodape}>
      <ThemedText type="subtitle">Venda no balcão</ThemedText>
      <ThemedText themeColor="textSecondary">
        Marque o que o cliente pediu. A comanda aparece no Caixa para receber o pagamento.
      </ThemedText>
      <Cartao>
        <Pilulas opcoes={DESTINOS} valor={destino} aoEscolher={setDestino} />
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
