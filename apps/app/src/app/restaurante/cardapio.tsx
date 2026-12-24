import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { abrirDaApi } from '@/lib/abrir-link';
import { api, type Cardapio, type CardapioMesa, ErroApi, type ItemCardapio, type MeuRestaurante } from '@/lib/api';
import { esgotado, precisaRepor, textoEstoque } from '@/lib/estoque';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

export default function CardapioTela() {
  const { token } = useExigirLogin();
  const [cardapio, setCardapio] = useState<Cardapio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [novaCategoria, setNovaCategoria] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [loja, setLoja] = useState<MeuRestaurante | null>(null);
  const [mudandoMesa, setMudandoMesa] = useState(false);

  const carregar = useCallback(() => {
    if (!token) return;
    api<Cardapio>('/restaurantes/meu/cardapio', { token })
      .then(setCardapio)
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    api<MeuRestaurante>('/restaurantes/meu', { token })
      .then(setLoja)
      .catch(() => {});
  }, [token]);

  async function escolherCardapioMesa(cardapioMesa: CardapioMesa) {
    if (!loja || loja.cardapioMesa === cardapioMesa) return;
    setErro(null);
    setMudandoMesa(true);
    try {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { cardapioMesa } });
      setLoja({ ...loja, cardapioMesa });
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setMudandoMesa(false);
    }
  }

  async function abrir(caminho: string) {
    setErro(null);
    try {
      await abrirDaApi(caminho);
    } catch {
      setErro('Não foi possível abrir o cardápio. Tente de novo.');
    }
  }

  useFocusEffect(carregar);

  async function criarCategoria() {
    setErro(null);
    setSalvando(true);
    try {
      await api('/restaurantes/meu/categorias', { metodo: 'POST', token, corpo: { nome: novaCategoria } });
      setNovaCategoria('');
      carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setSalvando(false);
    }
  }

  async function alternar(item: ItemCardapio) {
    // Atualiza a tela na hora e desfaz se a API recusar.
    const trocar = (c: Cardapio, disponivel: boolean): Cardapio => {
      const mudar = (i: ItemCardapio) => (i.id === item.id ? { ...i, disponivel } : i);
      return {
        categorias: c.categorias.map((cat) => ({ ...cat, itens: cat.itens.map(mudar) })),
        semCategoria: c.semCategoria.map(mudar),
      };
    };
    setCardapio((c) => (c ? trocar(c, !item.disponivel) : c));
    try {
      await api(`/restaurantes/meu/itens/${item.id}`, {
        metodo: 'PATCH',
        token,
        corpo: { disponivel: !item.disponivel },
      });
    } catch (e) {
      setCardapio((c) => (c ? trocar(c, item.disponivel) : c));
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  async function alternarCategoria(id: string, ativa: boolean) {
    const trocar = (c: Cardapio, valor: boolean): Cardapio => ({
      ...c,
      categorias: c.categorias.map((cat) => (cat.id === id ? { ...cat, ativa: valor } : cat)),
    });
    setCardapio((c) => (c ? trocar(c, ativa) : c));
    try {
      await api(`/restaurantes/meu/categorias/${id}`, { metodo: 'PATCH', token, corpo: { ativa } });
    } catch (e) {
      setCardapio((c) => (c ? trocar(c, !ativa) : c));
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  if (!cardapio) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  const paraRepor = [...cardapio.categorias.flatMap((c) => c.itens), ...cardapio.semCategoria]
    .filter(precisaRepor)
    .sort((a, b) => a.estoque! - b.estoque!);
  const vazio = cardapio.categorias.length === 0 && cardapio.semCategoria.length === 0;

  return (
    <Tela>
      <ThemedText type="subtitle">Cardápio</ThemedText>
      <ThemedText themeColor="textSecondary">
        Use a chave ao lado de cada item ou categoria para desativar. O que estiver desativado some do cardápio do
        cliente.
      </ThemedText>
      <Botao titulo="Novo item" onPress={() => router.push('/restaurante/item')} />

      {paraRepor.length ? (
        <Cartao destaque>
          <ThemedText type="smallBold">Repor estoque ({paraRepor.length})</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Estão acabando. Digite quanto chegou para somar ao estoque.
          </ThemedText>
          {paraRepor.map((item) => (
            <Repor key={item.id} item={item} token={token} aoRepor={carregar} />
          ))}
        </Cartao>
      ) : null}

      {loja ? (
        <Cartao>
          {loja.atendeMesas ? (
            <>
              <ThemedText type="smallBold">Atendimento das mesas</ThemedText>
              <Pilulas
                opcoes={OPCOES_CARDAPIO_MESA}
                valor={loja.cardapioMesa}
                desativado={!loja.acesso.dono || mudandoMesa}
                aoEscolher={escolherCardapioMesa}
              />
              <ThemedText type="small" themeColor="textSecondary">
                {loja.cardapioMesa === 'manual'
                  ? 'Cardápio manual: o cliente recebe o cardápio impresso e o garçom anota o pedido e lança pelo celular, em Fazer pedido no painel. O QR Code da mesa só mostra o cardápio e a comanda.'
                  : 'Cardápio digital: o cliente escaneia o QR Code da mesa, escolhe no cardápio e o pedido chega direto em Acompanhar pedidos.'}
              </ThemedText>
              {!loja.acesso.dono ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Só o dono do restaurante pode mudar esta opção.
                </ThemedText>
              ) : null}
            </>
          ) : null}
          <ThemedText type="smallBold" style={{ marginTop: loja.atendeMesas ? Spacing.two : 0 }}>
            Cardápio impresso
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Com os itens e categorias ativos, nomes, descrições e preços.
            {loja.situacao !== 'aprovado' ? ' Disponível depois que o cadastro da loja for aprovado.' : ''}
          </ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo="Imprimir cardápio"
                variante="secundario"
                desativado={loja.situacao !== 'aprovado'}
                onPress={() => abrir(`/lojas/${loja.id}/cardapio/imprimir`)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao
                titulo="Baixar PDF"
                variante="secundario"
                desativado={loja.situacao !== 'aprovado'}
                onPress={() => abrir(`/lojas/${loja.id}/cardapio/pdf`)}
              />
            </View>
          </View>
        </Cartao>
      ) : null}

      {vazio ? (
        <ThemedText type="small" themeColor="textSecondary">
          Comece criando categorias (ex.: Pratos, Bebidas) e depois os itens.
        </ThemedText>
      ) : null}

      {cardapio.categorias.map((cat) => (
        <Secao
          key={cat.id}
          titulo={cat.nome}
          itens={cat.itens}
          aoAlternar={alternar}
          ativa={cat.ativa}
          aoAlternarCategoria={() => alternarCategoria(cat.id, !cat.ativa)}
        />
      ))}
      {cardapio.semCategoria.length ? (
        <Secao titulo="Sem categoria" itens={cardapio.semCategoria} aoAlternar={alternar} />
      ) : null}

      <Cartao>
        <Campo
          rotulo="Nova categoria"
          placeholder="Ex.: Bebidas"
          value={novaCategoria}
          onChangeText={setNovaCategoria}
        />
        <Botao
          titulo="Criar categoria"
          variante="secundario"
          onPress={criarCategoria}
          carregando={salvando}
          desativado={!novaCategoria.trim()}
        />
      </Cartao>
      <Erro mensagem={erro} />
    </Tela>
  );
}

/** Produto acabando: soma o que chegou, sem abrir o cadastro. */
function Repor({ item, token, aoRepor }: { item: ItemCardapio; token: string | null; aoRepor: () => void }) {
  const tema = useTheme();
  const [quantidade, setQuantidade] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function repor() {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/itens/${item.id}/estoque`, {
        metodo: 'POST',
        token,
        corpo: { quantidade: Number(quantidade) },
      });
      setQuantidade('');
      aoRepor();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <View style={[estilos.repor, { borderTopColor: tema.border }]}>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <ThemedText style={{ flex: 1 }}>{item.nome}</ThemedText>
        <ThemedText type="smallBold" style={{ color: esgotado(item) ? tema.danger : tema.primary }}>
          {textoEstoque(item.estoque!)}
        </ThemedText>
      </View>
      <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Quanto chegou"
            accessibilityLabel={`Quanto chegou de ${item.nome}`}
            placeholder="Ex.: 24"
            keyboardType="number-pad"
            value={quantidade}
            onChangeText={(v) => setQuantidade(v.replace(/\D/g, '').slice(0, 6))}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Botao titulo="Somar" carregando={ocupado} desativado={!Number(quantidade)} onPress={repor} />
        </View>
      </View>
      <Erro mensagem={erro} />
    </View>
  );
}

const OPCOES_CARDAPIO_MESA: { valor: CardapioMesa; rotulo: string }[] = [
  { valor: 'digital', rotulo: 'Cardápio digital (QR Code)' },
  { valor: 'manual', rotulo: 'Cardápio manual (garçom)' },
];

function Secao({
  titulo,
  itens,
  aoAlternar,
  ativa = true,
  aoAlternarCategoria,
}: {
  titulo: string;
  itens: ItemCardapio[];
  aoAlternar: (item: ItemCardapio) => void;
  ativa?: boolean;
  aoAlternarCategoria?: () => void;
}) {
  const tema = useTheme();
  return (
    <Cartao>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold" style={{ opacity: ativa ? 1 : 0.5 }}>
            {titulo}
          </ThemedText>
          {aoAlternarCategoria ? (
            <ThemedText type="small" themeColor="textSecondary">
              {ativa ? 'Categoria ativa' : 'Categoria desativada: não aparece para o cliente'}
            </ThemedText>
          ) : null}
        </View>
        {aoAlternarCategoria ? (
          <Switch
            accessibilityLabel={`Categoria ${titulo} ativa`}
            value={ativa}
            onValueChange={aoAlternarCategoria}
            trackColor={{ true: tema.primary, false: tema.border }}
            thumbColor="#ffffff"
          />
        ) : null}
      </View>
      {itens.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nenhum item nesta categoria.
        </ThemedText>
      ) : null}
      {itens.map((item) => (
        <View key={item.id} style={[estilos.linha, { borderTopColor: tema.border }]}>
          <Pressable
            style={{ flex: 1 }}
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/restaurante/item', params: { id: item.id } })}>
            <ThemedText style={{ opacity: item.disponivel ? 1 : 0.5 }}>{item.nome}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {formatarPreco(item.precoCentavos)}
              {item.disponivel ? '' : ' · desativado'}
              {item.estoque != null ? ` · ${textoEstoque(item.estoque)}` : ''}
              {item.disponivel && esgotado(item) ? ' (não aparece para o cliente)' : ''}
              {item.grupos.length ? ` · ${item.grupos.length} grupo(s) de adicionais` : ''}
            </ThemedText>
          </Pressable>
          <Switch
            accessibilityLabel={`${item.nome} disponível`}
            value={item.disponivel}
            onValueChange={() => aoAlternar(item)}
            trackColor={{ true: tema.primary, false: tema.border }}
            thumbColor="#ffffff"
          />
        </View>
      ))}
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  repor: { gap: Spacing.two, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  linha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
