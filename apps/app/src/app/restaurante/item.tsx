import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';

import { CampoFoto } from '@/components/campo-foto';
import { CamposFiscais, type Codigos, codigosParaEnviar, SEM_CODIGOS, textosDosCodigos } from '@/components/campos-fiscais';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Cardapio, ErroApi, type GrupoAdicionais, type ItemCardapio, type MeuRestaurante } from '@/lib/api';
import { ESTOQUE_MINIMO_PADRAO } from '@/lib/estoque';
import { formatarPreco, lerPreco, precoParaCampo } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Lê as opções digitadas, uma por linha: "Pirão" ou "Pirão - 5,00". */
function lerOpcoes(texto: string): { nome: string; precoCentavos: number }[] | null {
  const linhas = texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const opcoes = linhas.map((linha) => {
    const [nome, preco] = linha.split(/\s+-\s+/);
    if (preco === undefined) return { nome, precoCentavos: 0 };
    const centavos = lerPreco(preco);
    return centavos === null ? null : { nome, precoCentavos: centavos };
  });
  return opcoes.every((o) => o !== null) && opcoes.length
    ? (opcoes as { nome: string; precoCentavos: number }[])
    : null;
}

export default function ItemTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const { id: idParam } = useLocalSearchParams<{ id?: string }>();
  const [id, setId] = useState<string | undefined>(idParam);
  const [carregando, setCarregando] = useState(true);
  const [categorias, setCategorias] = useState<{ id: string; nome: string }[]>([]);
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [preco, setPreco] = useState('');
  const [custo, setCusto] = useState('');
  const [categoriaId, setCategoriaId] = useState<string | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [preparo, setPreparo] = useState('');
  const [disponivel, setDisponivel] = useState(true);
  /** Vazio = sem controle de estoque. `estoqueSalvo` é o que veio do servidor, para só mandar se a pessoa mudou. */
  const [estoque, setEstoque] = useState('');
  const [estoqueSalvo, setEstoqueSalvo] = useState('');
  const [estoqueMinimo, setEstoqueMinimo] = useState('');
  /** Só na loja "Com fiscal": códigos de imposto próprios deste produto. */
  const [emiteNota, setEmiteNota] = useState(false);
  const [codigos, setCodigos] = useState<Codigos>(SEM_CODIGOS);
  const [grupos, setGrupos] = useState<GrupoAdicionais[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [grupoNome, setGrupoNome] = useState('');
  const [grupoMin, setGrupoMin] = useState('0');
  const [grupoMax, setGrupoMax] = useState('1');
  const [grupoOpcoes, setGrupoOpcoes] = useState('');

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const cardapio = await api<Cardapio>('/restaurantes/meu/cardapio', { token });
      setCategorias(cardapio.categorias.map((c) => ({ id: c.id, nome: c.nome })));
      const todos: ItemCardapio[] = [...cardapio.categorias.flatMap((c) => c.itens), ...cardapio.semCategoria];
      const item = id ? todos.find((i) => i.id === id) : undefined;
      if (item) {
        setNome(item.nome);
        setDescricao(item.descricao ?? '');
        setPreco(precoParaCampo(item.precoCentavos));
        setCusto(item.custoCentavos != null ? precoParaCampo(item.custoCentavos) : '');
        setCategoriaId(item.categoriaId);
        setFotoUrl(item.fotoUrl);
        setPreparo(item.tempoPreparoMin ? String(item.tempoPreparoMin) : '');
        setDisponivel(item.disponivel);
        const atual = item.estoque == null ? '' : String(item.estoque);
        setEstoque(atual);
        setEstoqueSalvo(atual);
        setEstoqueMinimo(item.estoqueMinimo == null ? '' : String(item.estoqueMinimo));
        setCodigos(textosDosCodigos(item));
        setGrupos(item.grupos);
      }
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setCarregando(false);
    }
  }, [token, id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (!token) return;
    api<MeuRestaurante>('/restaurantes/meu', { token })
      .then((r) => setEmiteNota(r.emiteNota))
      .catch(() => {});
  }, [token]);

  async function executar(acao: () => Promise<void>) {
    setErro(null);
    setSalvando(true);
    try {
      await acao();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setSalvando(false);
    }
  }

  const precoCentavos = lerPreco(preco);
  const custoCentavos = custo.trim() ? lerPreco(custo) : null;
  const custoInvalido = !!custo.trim() && custoCentavos === null;

  const salvar = () =>
    executar(async () => {
      if (precoCentavos === null) throw new ErroApi(400, 'Preço inválido. Use o formato 25,90.');
      if (custoInvalido) throw new ErroApi(400, 'Custo inválido. Use o formato 12,50.');
      const corpo = {
        nome,
        descricao: descricao || null,
        precoCentavos,
        custoCentavos,
        categoriaId,
        fotoUrl: fotoUrl || null,
        tempoPreparoMin: Number(preparo) || null,
        disponivel,
        // Só vai se mudou: enquanto a tela estava aberta, um pedido pode ter baixado o estoque.
        ...(estoque !== estoqueSalvo ? { estoque: estoque === '' ? null : Number(estoque) } : {}),
        estoqueMinimo: estoque === '' || estoqueMinimo === '' ? null : Number(estoqueMinimo),
        ...(emiteNota ? codigosParaEnviar(codigos) : {}),
      };
      if (id) {
        await api(`/restaurantes/meu/itens/${id}`, { metodo: 'PATCH', token, corpo });
        router.back();
      } else {
        const novo = await api<ItemCardapio>('/restaurantes/meu/itens', { metodo: 'POST', token, corpo });
        // Fica na tela para o restaurante poder adicionar os adicionais.
        setEstoqueSalvo(estoque);
        setId(novo.id);
        router.setParams({ id: novo.id });
      }
    });

  const apagar = () =>
    executar(async () => {
      await api(`/restaurantes/meu/itens/${id}`, { metodo: 'DELETE', token });
      router.back();
    });

  const criarGrupo = () =>
    executar(async () => {
      const opcoes = lerOpcoes(grupoOpcoes);
      if (!opcoes) throw new ErroApi(400, 'Confira as opções: uma por linha, com o preço depois de " - " se houver.');
      const grupo = await api<GrupoAdicionais>(`/restaurantes/meu/itens/${id}/grupos`, {
        metodo: 'POST',
        token,
        corpo: { nome: grupoNome, minimo: Number(grupoMin) || 0, maximo: Number(grupoMax) || 1, opcoes },
      });
      setGrupos((g) => [...g, grupo]);
      setGrupoNome('');
      setGrupoOpcoes('');
      setGrupoMin('0');
      setGrupoMax('1');
    });

  const apagarGrupo = (grupoId: string) =>
    executar(async () => {
      await api(`/restaurantes/meu/grupos/${grupoId}`, { metodo: 'DELETE', token });
      setGrupos((g) => g.filter((x) => x.id !== grupoId));
    });

  if (carregando) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">{id ? 'Editar item' : 'Novo item'}</ThemedText>
      <CampoFoto
        rotulo="Foto do produto (opcional)"
        valor={fotoUrl}
        aoMudar={setFotoUrl}
        dica="Pratos com foto costumam vender mais."
      />
      <Campo rotulo="Nome" placeholder="Ex.: Moqueca capixaba" value={nome} onChangeText={setNome} />
      <Campo
        rotulo="Composição"
        placeholder="Ex.: Peixe, camarão, tomate, coentro e urucum. Serve 2 pessoas."
        value={descricao}
        onChangeText={setDescricao}
        multiline
      />
      <Campo
        rotulo="Preço (R$)"
        placeholder="25,90"
        keyboardType="decimal-pad"
        value={preco}
        onChangeText={setPreco}
        dica={preco && precoCentavos === null ? 'Use o formato 25,90.' : undefined}
      />
      <Campo
        rotulo="Tempo de preparo (minutos, opcional)"
        placeholder="Ex.: 25"
        keyboardType="number-pad"
        value={preparo}
        onChangeText={(v) => setPreparo(v.replace(/\D/g, '').slice(0, 3))}
      />
      <Campo
        rotulo="Custo para fazer (R$, opcional)"
        placeholder="12,50"
        keyboardType="decimal-pad"
        value={custo}
        onChangeText={setCusto}
        dica={
          custoInvalido
            ? 'Use o formato 12,50.'
            : 'Só você vê. Serve para calcular o lucro e o produto mais rentável nas métricas.'
        }
      />

      <Campo
        rotulo="Estoque (unidades, opcional)"
        placeholder="Ex.: 24"
        keyboardType="number-pad"
        value={estoque}
        onChangeText={(v) => setEstoque(v.replace(/\D/g, '').slice(0, 6))}
        dica="Bom para bebidas e sobremesas prontas. Cada pedido baixa sozinho e, quando acaba, o produto some do cardápio do cliente. Deixe vazio para não controlar."
      />
      {estoque !== '' ? (
        <Campo
          rotulo="Avisar para repor quando chegar a"
          placeholder={String(ESTOQUE_MINIMO_PADRAO)}
          keyboardType="number-pad"
          value={estoqueMinimo}
          onChangeText={(v) => setEstoqueMinimo(v.replace(/\D/g, '').slice(0, 6))}
        />
      ) : null}

      {emiteNota ? (
        <Cartao>
          <ThemedText type="smallBold">Códigos de imposto da nota fiscal</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Preencha só se este produto for diferente do padrão da loja, como as bebidas. Vazio, vale o padrão de Minha
            loja. Na dúvida, pergunte ao contador.
          </ThemedText>
          <CamposFiscais valor={codigos} aoMudar={setCodigos} />
        </Cartao>
      ) : null}

      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Categoria</ThemedText>
        <View style={estilos.chips}>
          {[{ id: null, nome: 'Sem categoria' }, ...categorias].map((c) => {
            const ativa = categoriaId === c.id;
            return (
              <Pressable
                key={c.id ?? 'nenhuma'}
                accessibilityRole="radio"
                accessibilityState={{ checked: ativa }}
                onPress={() => setCategoriaId(c.id)}
                style={[
                  estilos.chip,
                  {
                    borderColor: ativa ? tema.primary : tema.border,
                    backgroundColor: ativa ? tema.primary : 'transparent',
                  },
                ]}>
                <ThemedText type="small" style={{ color: ativa ? tema.onPrimary : tema.text }}>
                  {c.nome}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={estilos.linha}>
        <ThemedText style={{ flex: 1 }}>Disponível para pedidos</ThemedText>
        <Switch
          accessibilityLabel="Disponível para pedidos"
          value={disponivel}
          onValueChange={setDisponivel}
          trackColor={{ true: tema.primary, false: tema.border }}
          thumbColor="#ffffff"
        />
      </View>

      <Erro mensagem={erro} />
      <Botao
        titulo={id ? 'Salvar alterações' : 'Criar item'}
        onPress={salvar}
        carregando={salvando}
        desativado={!nome.trim() || precoCentavos === null}
      />

      {id ? (
        <>
          <ThemedText type="smallBold" style={{ marginTop: Spacing.three }}>
            Adicionais
          </ThemedText>
          {grupos.map((g) => (
            <Cartao key={g.id}>
              <ThemedText type="smallBold">{g.nome}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {g.minimo > 0
                  ? `Obrigatório, escolha ${g.minimo === g.maximo ? g.minimo : `de ${g.minimo} a ${g.maximo}`}`
                  : `Opcional, até ${g.maximo}`}
              </ThemedText>
              {g.adicionais.map((a) => (
                <ThemedText key={a.id} type="small">
                  {a.nome}
                  {a.precoCentavos ? ` (+ ${formatarPreco(a.precoCentavos)})` : ''}
                </ThemedText>
              ))}
              <Botao titulo="Apagar grupo" variante="secundario" onPress={() => apagarGrupo(g.id)} />
            </Cartao>
          ))}
          <Cartao>
            <ThemedText type="smallBold">Novo grupo de adicionais</ThemedText>
            <Campo
              rotulo="Nome do grupo"
              placeholder="Ex.: Acompanhamento"
              value={grupoNome}
              onChangeText={setGrupoNome}
            />
            <View style={estilos.linha}>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Mínimo" keyboardType="number-pad" value={grupoMin} onChangeText={setGrupoMin} />
              </View>
              <View style={{ flex: 1 }}>
                <Campo rotulo="Máximo" keyboardType="number-pad" value={grupoMax} onChangeText={setGrupoMax} />
              </View>
            </View>
            <Campo
              rotulo="Opções, uma por linha"
              placeholder={'Arroz\nPirão - 5,00'}
              multiline
              numberOfLines={4}
              value={grupoOpcoes}
              onChangeText={setGrupoOpcoes}
              dica='Mínimo 0 deixa o grupo opcional. Para cobrar a mais, escreva " - " e o preço.'
            />
            <Botao
              titulo="Adicionar grupo"
              variante="secundario"
              onPress={criarGrupo}
              carregando={salvando}
              desativado={!grupoNome.trim() || !grupoOpcoes.trim()}
            />
          </Cartao>
          <Botao titulo="Apagar item" variante="secundario" onPress={apagar} />
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Depois de criar o item, você pode adicionar os adicionais (ex.: ponto da carne, extras).
        </ThemedText>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
