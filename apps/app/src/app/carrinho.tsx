import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Loja, type Pedido } from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { formatarPreco } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

export default function CarrinhoTela() {
  const carrinho = useCarrinho();
  const { token } = useSessao();
  const tema = useTheme();
  const [loja, setLoja] = useState<Loja | null>(null);
  const [endereco, setEndereco] = useState('');
  const [forma, setForma] = useState<'pix' | 'cartao'>('pix');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!carrinho.restauranteId) return;
    api<Loja[]>('/lojas').then((ls) => setLoja(ls.find((l) => l.id === carrinho.restauranteId) ?? null));
  }, [carrinho.restauranteId]);

  if (carrinho.linhas.length === 0) {
    return (
      <Tela>
        <ThemedText type="subtitle">Carrinho vazio</ThemedText>
        <Botao titulo="Ver restaurantes" onPress={() => router.replace('/')} />
      </Tela>
    );
  }

  const taxa = loja?.taxaEntregaCentavos ?? 0;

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
          endereco,
          formaPagamento: forma,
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
              <View style={estilos.botoes}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Menos ${l.nome}`} onPress={() => carrinho.mudarQuantidade(l.chave, l.quantidade - 1)}>
                  <ThemedText style={{ color: tema.primary }}>{l.quantidade === 1 ? 'Remover' : '− 1'}</ThemedText>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Mais ${l.nome}`} onPress={() => carrinho.mudarQuantidade(l.chave, l.quantidade + 1)}>
                  <ThemedText style={{ color: tema.primary }}>+ 1</ThemedText>
                </Pressable>
              </View>
            </View>
            <ThemedText>{formatarPreco(l.precoUnitarioCentavos * l.quantidade)}</ThemedText>
          </View>
        ))}
        <View style={estilos.linha}>
          <ThemedText type="small" style={{ flex: 1 }}>
            Entrega
          </ThemedText>
          <ThemedText type="small">{taxa ? formatarPreco(taxa) : 'Grátis'}</ThemedText>
        </View>
        <View style={estilos.linha}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            Total
          </ThemedText>
          <ThemedText type="smallBold">{formatarPreco(carrinho.subtotalCentavos + taxa)}</ThemedText>
        </View>
      </Cartao>

      <Campo rotulo="Endereço de entrega" placeholder="Rua, número, bairro, complemento" value={endereco} onChangeText={setEndereco} />
      <Campo rotulo="Observação (opcional)" placeholder="Ex.: sem cebola, troco, ponto de referência" value={observacao} onChangeText={setObservacao} />

      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Pagamento</ThemedText>
        <View style={estilos.botoes}>
          {(['pix', 'cartao'] as const).map((f) => (
            <Pressable
              key={f}
              accessibilityRole="radio"
              accessibilityState={{ checked: forma === f }}
              onPress={() => setForma(f)}
              style={[estilos.chip, { borderColor: forma === f ? tema.primary : tema.border, backgroundColor: forma === f ? tema.primary : 'transparent' }]}>
              <ThemedText style={{ color: forma === f ? tema.onPrimary : tema.text }}>{f === 'pix' ? 'Pix' : 'Cartão'}</ThemedText>
            </Pressable>
          ))}
        </View>
      </View>

      <Erro mensagem={erro} />
      <Botao
        titulo={token ? 'Fazer pedido' : 'Entrar para pedir'}
        onPress={finalizar}
        carregando={enviando}
        desativado={!!token && !endereco.trim()}
      />
    </Tela>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  botoes: { flexDirection: 'row', gap: Spacing.three, marginTop: Spacing.one },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
});
