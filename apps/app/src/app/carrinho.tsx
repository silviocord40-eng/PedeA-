import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CampoEndereco, type EnderecoEscolhido } from '@/components/campo-endereco';
import { EntrarPeloCelular } from '@/components/entrar-pelo-celular';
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
import { formatarPreco, lerPreco, mascaraCelular } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

export default function CarrinhoTela() {
  const carrinho = useCarrinho();
  const { token, usuario, sair } = useSessao();
  const tema = useTheme();
  const [loja, setLoja] = useState<Loja | null>(null);
  const [tipo, setTipo] = useState<'entrega' | 'retirada'>('entrega');
  const [nome, setNome] = useState('');
  const [endereco, setEndereco] = useState<EnderecoEscolhido>({ endereco: '', latitude: null, longitude: null });
  const [complemento, setComplemento] = useState('');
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

  // Ao entrar com o celular, o cadastro do cliente preenche nome e endereço.
  useEffect(() => {
    if (!usuario) return;
    setNome((n) => n || usuario.nome);
    if (usuario.endereco) {
      setEndereco((e) =>
        e.endereco
          ? e
          : { endereco: usuario.endereco!, latitude: usuario.latitude ?? null, longitude: usuario.longitude ?? null },
      );
      setComplemento((c) => c || usuario.complemento || '');
    }
  }, [usuario]);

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
  const nomeOk = nome.trim().length >= 3;
  const enderecoOk = retirada || endereco.endereco.trim().length >= 5;

  /** Volta ao cardápio do restaurante, sem perder o que já está no carrinho. */
  function continuar() {
    if (router.canGoBack()) router.back();
    else if (loja?.slug) router.replace({ pathname: '/r/[slug]', params: { slug: loja.slug } });
    else router.replace('/');
  }

  async function finalizar() {
    if (!token) return;
    setErro(null);
    setEnviando(true);
    try {
      const pedido = await api<Pedido>('/pedidos', {
        metodo: 'POST',
        token,
        corpo: {
          restauranteId: carrinho.restauranteId,
          tipo,
          nome: nome.trim(),
          ...(retirada
            ? {}
            : {
                endereco: endereco.endereco.trim(),
                complemento: complemento.trim() || undefined,
                ...(endereco.latitude != null ? { latitude: endereco.latitude, longitude: endereco.longitude } : {}),
              }),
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
              <ThemedText>{l.nome}</ThemedText>
              {l.adicionaisTexto ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {l.adicionaisTexto}
                </ThemedText>
              ) : null}
              <Quantidade
                nome={l.nome}
                quantidade={l.quantidade}
                aoMudar={(q) => carrinho.mudarQuantidade(l.chave, q)}
              />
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
      <Cartao>
        <ThemedText type="smallBold">Seus dados</ThemedText>
        {!token || !usuario ? (
          <EntrarPeloCelular />
        ) : (
          <>
            <Campo
              rotulo="Nome completo"
              placeholder="Ex.: Maria da Silva"
              autoComplete="name"
              autoCapitalize="words"
              value={nome}
              onChangeText={setNome}
              dica={nome.trim() && !nomeOk ? 'Informe seu nome completo.' : undefined}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
              <ThemedText type="small" style={{ flex: 1 }}>
                Celular: {mascaraCelular(usuario.telefone.replace('+55', ''))}
              </ThemedText>
              <Pressable accessibilityRole="button" onPress={sair}>
                <ThemedText type="small" style={{ color: tema.primary }}>
                  Não é você?
                </ThemedText>
              </Pressable>
            </View>
            {retirada ? null : (
              <>
                <CampoEndereco
                  valor={endereco}
                  aoMudar={setEndereco}
                  token={token}
                  cidade={loja?.cidade}
                  uf={loja?.uf}
                />
                <Campo
                  rotulo="Complemento (opcional)"
                  placeholder="Apto, bloco, ponto de referência"
                  value={complemento}
                  onChangeText={setComplemento}
                />
              </>
            )}
          </>
        )}
      </Cartao>
      <Campo
        rotulo="Observação (opcional)"
        placeholder="Ex.: sem cebola"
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
        titulo={token ? `Fechar pedido · ${formatarPreco(total)}` : 'Informe seu celular para fechar o pedido'}
        onPress={finalizar}
        carregando={enviando}
        desativado={!token || !nomeOk || !enderecoOk || trocoInvalido}
      />
      <Botao titulo="Continuar escolhendo" variante="secundario" onPress={continuar} />
    </Tela>
  );
}

/** − 2 + : com 1 unidade, o botão da esquerda vira a lixeira e remove o item do pedido. */
function Quantidade({
  nome,
  quantidade,
  aoMudar,
}: {
  nome: string;
  quantidade: number;
  aoMudar: (quantidade: number) => void;
}) {
  const tema = useTheme();
  const ultimo = quantidade <= 1;
  const botao = {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: tema.border,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.two }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={ultimo ? `Remover ${nome}` : `Diminuir ${nome}`}
        hitSlop={6}
        onPress={() => aoMudar(quantidade - 1)}
        style={({ pressed }) => [botao, pressed && { backgroundColor: tema.backgroundElement }]}>
        <Ionicons name={ultimo ? 'trash-outline' : 'remove'} size={18} color={ultimo ? '#E03131' : tema.text} />
      </Pressable>
      <ThemedText
        type="smallBold"
        style={{ minWidth: 24, textAlign: 'center' }}
        accessibilityLabel={`${quantidade} unidades`}>
        {quantidade}
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Aumentar ${nome}`}
        hitSlop={6}
        onPress={() => aoMudar(quantidade + 1)}
        style={({ pressed }) => [
          botao,
          { borderColor: tema.primary },
          pressed && { backgroundColor: tema.backgroundElement },
        ]}>
        <Ionicons name="add" size={18} color={tema.primary} />
      </Pressable>
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
});
