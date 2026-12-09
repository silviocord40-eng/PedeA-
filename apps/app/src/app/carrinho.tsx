import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { MapaEndereco } from '@/components/mapa-endereco';
import {
  api,
  type CardapioPublico,
  ErroApi,
  faixaDeTempo,
  type FormaPagamento,
  type Loja,
  type Pedido,
} from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { formatarPreco, lerPreco } from '@/lib/formatar';
import { verNoMapa } from '@/lib/mapa';
import { useSessao } from '@/lib/sessao';

export default function CarrinhoTela() {
  const carrinho = useCarrinho();
  const { token } = useSessao();
  const tema = useTheme();
  const [loja, setLoja] = useState<Loja | null>(null);
  const [tipo, setTipo] = useState<'entrega' | 'retirada'>('entrega');
  const [endereco, setEndereco] = useState('');
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [troco, setTroco] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!carrinho.restauranteId) return;
    api<CardapioPublico>(`/lojas/${carrinho.restauranteId}/cardapio`)
      .then((d) => {
        setLoja(d.restaurante);
        // Se a loja só faz uma das duas, já deixa escolhida.
        if (!d.restaurante.aceitaDelivery && d.restaurante.aceitaRetirada) setTipo('retirada');
      })
      .catch(() => {});
  }, [carrinho.restauranteId]);

  if (carrinho.linhas.length === 0) {
    return (
      <Tela>
        <ThemedText type="subtitle">Carrinho vazio</ThemedText>
        <Botao titulo="Voltar ao cardápio" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Tela>
    );
  }

  const retirada = tipo === 'retirada';
  const taxa = retirada ? 0 : (loja?.taxaEntregaCentavos ?? 0);
  const total = carrinho.subtotalCentavos + taxa;
  const trocoCentavos = troco.trim() ? lerPreco(troco) : null;
  const trocoInvalido = forma === 'dinheiro' && !!troco.trim() && (trocoCentavos === null || trocoCentavos < total);
  // O endereço com a cidade da loja, para o mapa achar o lugar certo.
  const enderecoNoMapa =
    endereco.trim().length >= 8 && loja?.cidade ? `${endereco.trim()}, ${loja.cidade} - ${loja.uf ?? ''}` : null;

  /** Volta ao cardápio do restaurante, sem perder o que já está no carrinho. */
  function continuar() {
    if (router.canGoBack()) router.back();
    else if (loja?.slug) router.replace({ pathname: '/r/[slug]', params: { slug: loja.slug } });
    else router.replace('/');
  }

  async function finalizar() {
    if (!token) {
      router.push({ pathname: '/entrar', params: { perfil: 'cliente' } });
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const pedido = await api<Pedido>('/pedidos', {
        metodo: 'POST',
        token,
        corpo: {
          restauranteId: carrinho.restauranteId,
          tipo,
          endereco: retirada ? undefined : endereco,
          formaPagamento: forma,
          trocoParaCentavos: forma === 'dinheiro' ? trocoCentavos : undefined,
          observacao: observacao || undefined,
          itens: carrinho.linhas.map((l) => ({ itemId: l.itemId, quantidade: l.quantidade, adicionais: l.adicionais })),
        },
      });
      carrinho.limpar();
      router.replace({ pathname: '/pedido/[id]', params: { id: pedido.id } });
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Seu pedido</ThemedText>
      {loja ? <ThemedText themeColor="textSecondary">{loja.nome}</ThemedText> : null}
      <Cartao>
        {carrinho.linhas.map((l) => (
          <View key={l.chave} style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <ThemedText>
                {l.quantidade}× {l.nome}
              </ThemedText>
              {l.adicionaisTexto ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {l.adicionaisTexto}
                </ThemedText>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remover ${l.nome}`}
                onPress={() => carrinho.mudarQuantidade(l.chave, 0)}>
                <ThemedText type="small" style={{ color: tema.primary }}>
                  Remover
                </ThemedText>
              </Pressable>
            </View>
            <ThemedText>{formatarPreco(l.precoUnitarioCentavos * l.quantidade)}</ThemedText>
          </View>
        ))}
        <View style={estilos.linha}>
          <ThemedText type="small" style={{ flex: 1 }}>
            {retirada ? 'Retirada na loja' : 'Taxa de entrega'}
          </ThemedText>
          <ThemedText type="small">{retirada ? 'Sem taxa' : taxa ? formatarPreco(taxa) : 'Grátis'}</ThemedText>
        </View>
        <View style={estilos.linha}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            Total
          </ThemedText>
          <ThemedText type="smallBold">{formatarPreco(total)}</ThemedText>
        </View>
      </Cartao>

      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Como você quer receber?</ThemedText>
        <Pilulas
          opcoes={[
            ...(loja?.aceitaDelivery !== false ? [{ valor: 'entrega' as const, rotulo: 'Entrega' }] : []),
            ...(loja?.aceitaRetirada ? [{ valor: 'retirada' as const, rotulo: 'Retirar na loja' }] : []),
          ]}
          valor={tipo}
          aoEscolher={setTipo}
        />
        {loja ? (
          <ThemedText type="small" themeColor="textSecondary">
            {retirada
              ? `Fica pronto em ${faixaDeTempo(loja.tempoRetirada)}. Retire em: ${loja.endereco}`
              : `Chega em ${faixaDeTempo(loja.tempoEntrega)} · taxa de entrega ${
                  loja.taxaEntregaCentavos ? formatarPreco(loja.taxaEntregaCentavos) : 'grátis'
                }`}
          </ThemedText>
        ) : null}
      </View>
      {retirada ? null : (
        <Campo
          rotulo="Endereço de entrega"
          placeholder="Rua, número, bairro, complemento"
          value={endereco}
          onChangeText={setEndereco}
        />
      )}
      {!retirada && enderecoNoMapa ? (
        <View style={{ gap: Spacing.one }}>
          <MapaEndereco endereco={enderecoNoMapa} />
          <Pressable accessibilityRole="button" onPress={() => verNoMapa(enderecoNoMapa)}>
            <ThemedText type="small" style={{ color: tema.primary }}>
              Conferir o endereço no Google Maps
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      <Campo
        rotulo="Observação (opcional)"
        placeholder="Ex.: sem cebola, troco, ponto de referência"
        value={observacao}
        onChangeText={setObservacao}
      />

      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Pagamento</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Pagar agora pelo app
        </ThemedText>
        <Pilulas
          opcoes={[
            { valor: 'pix', rotulo: 'Pix' },
            { valor: 'cartao', rotulo: 'Cartão de crédito' },
          ]}
          valor={forma === 'pix' || forma === 'cartao' ? forma : null}
          aoEscolher={setForma}
        />
        <ThemedText type="small" themeColor="textSecondary" style={{ marginTop: Spacing.one }}>
          {retirada ? 'Pagar na retirada' : 'Pagar na entrega'}
        </ThemedText>
        <Pilulas
          opcoes={[
            { valor: 'dinheiro', rotulo: 'Dinheiro' },
            { valor: 'debito', rotulo: 'Cartão de débito' },
          ]}
          valor={forma === 'dinheiro' || forma === 'debito' ? forma : null}
          aoEscolher={setForma}
        />
      </View>
      {forma === 'dinheiro' ? (
        <Campo
          rotulo="Troco para quanto? (opcional)"
          placeholder="Ex.: 100,00"
          keyboardType="decimal-pad"
          value={troco}
          onChangeText={setTroco}
          dica={
            trocoInvalido
              ? `O troco precisa ser para um valor maior que ${formatarPreco(total)}.`
              : 'Deixe vazio se vai pagar o valor certo.'
          }
        />
      ) : null}

      <Erro mensagem={erro} />
      <Botao
        titulo={token ? `Fechar pedido · ${formatarPreco(total)}` : 'Entrar e fechar pedido'}
        onPress={finalizar}
        carregando={enviando}
        desativado={!!token && ((!retirada && !endereco.trim()) || trocoInvalido)}
      />
      <Botao titulo="Continuar escolhendo" variante="secundario" onPress={continuar} />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
});
