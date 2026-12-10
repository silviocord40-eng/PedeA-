import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Cardapio, ErroApi, type ItemCardapio, type ResumoFidelidade } from '@/lib/api';
import { textoFidelidade } from '@/lib/fidelidade';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const MINIMO = 2;
const MAXIMO = 100;

/**
 * Programa de fidelidade: o dono escolhe quais produtos dão brinde e quantas unidades o cliente
 * precisa comprar para ganhar 1 grátis. O brinde entra sozinho no próximo pedido do cliente.
 */
export default function FidelidadeTela() {
  const { token } = useExigirLogin();
  const [itens, setItens] = useState<ItemCardapio[] | null>(null);
  const [resumo, setResumo] = useState<ResumoFidelidade[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const [cardapio, r] = await Promise.all([
        api<Cardapio>('/restaurantes/meu/cardapio', { token }),
        api<ResumoFidelidade[]>('/restaurantes/meu/fidelidade', { token }),
      ]);
      setItens([...cardapio.categorias.flatMap((c) => c.itens), ...cardapio.semCategoria]);
      setResumo(r);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const noPrograma = itens?.filter((i) => i.fidelidadeMeta) ?? [];
  const fora = itens?.filter((i) => !i.fidelidadeMeta) ?? [];

  return (
    <Tela>
      <ThemedText type="subtitle">Programa de fidelidade</ThemedText>
      <ThemedText themeColor="textSecondary">
        Escolha os produtos que dão brinde e quantas unidades o cliente precisa comprar para ganhar 1 grátis. Contam os
        pedidos de delivery e retirada já entregues. O brinde entra sozinho no próximo pedido do produto: o item sai de
        graça e só os adicionais são cobrados.
      </ThemedText>
      <Erro mensagem={erro} />
      {!itens ? (
        erro ? null : (
          <ActivityIndicator />
        )
      ) : itens.length === 0 ? (
        <ThemedText themeColor="textSecondary">Cadastre os produtos no Cardápio para montar o programa.</ThemedText>
      ) : (
        <>
          <ThemedText type="smallBold">
            {noPrograma.length
              ? `No programa (${noPrograma.length})`
              : 'Nenhum produto no programa ainda. Escolha abaixo.'}
          </ThemedText>
          {noPrograma.map((item) => (
            <Produto
              key={item.id}
              item={item}
              resumo={resumo.find((r) => r.itemId === item.id)}
              token={token}
              aoSalvar={carregar}
            />
          ))}
          {fora.length ? <ThemedText type="smallBold">Outros produtos</ThemedText> : null}
          {fora.map((item) => (
            <Produto key={item.id} item={item} token={token} aoSalvar={carregar} />
          ))}
        </>
      )}
    </Tela>
  );
}

function Produto({
  item,
  resumo,
  token,
  aoSalvar,
}: {
  item: ItemCardapio;
  resumo?: ResumoFidelidade;
  token: string | null;
  aoSalvar: () => Promise<void>;
}) {
  const tema = useTheme();
  const atual = item.fidelidadeMeta ?? null;
  const [aberto, setAberto] = useState(false);
  const [quantidade, setQuantidade] = useState(atual ? String(atual) : '10');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setQuantidade(atual ? String(atual) : '10');
  }, [atual]);

  const numero = Number(quantidade);
  const valido = Number.isInteger(numero) && numero >= MINIMO && numero <= MAXIMO;

  async function salvar(meta: number | null) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/itens/${item.id}`, { metodo: 'PATCH', token, corpo: { fidelidadeMeta: meta } });
      setAberto(false);
      await aoSalvar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        <Miniatura url={item.fotoUrl} rotulo={item.nome} tamanho={48} />
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold">{item.nome}</ThemedText>
          {atual ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.one }}>
              <Ionicons name="gift-outline" size={16} color={tema.success} />
              <ThemedText type="small" style={{ color: tema.success, fontWeight: 700 }}>
                {textoFidelidade(atual)}
              </ThemedText>
            </View>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              {formatarPreco(item.precoCentavos)}
              {item.disponivel ? '' : ' · pausado'}
            </ThemedText>
          )}
        </View>
      </View>
      {atual && resumo ? (
        <ThemedText type="small" themeColor="textSecondary">
          {resumo.clientes} {resumo.clientes === 1 ? 'cliente participando' : 'clientes participando'} ·{' '}
          {resumo.brindesAUsar} {resumo.brindesAUsar === 1 ? 'brinde a usar' : 'brindes a usar'} ·{' '}
          {resumo.brindesUsados} {resumo.brindesUsados === 1 ? 'brinde entregue' : 'brindes entregues'}
        </ThemedText>
      ) : null}
      {aberto ? (
        <>
          <Campo
            rotulo="Quantas compras para ganhar 1 grátis?"
            placeholder="Ex.: 10"
            keyboardType="number-pad"
            value={quantidade}
            onChangeText={(t) => setQuantidade(t.replace(/\D/g, ''))}
            dica={
              valido
                ? `O cliente compra ${numero} e ganha o próximo de graça.`
                : `Use um número de ${MINIMO} a ${MAXIMO}.`
            }
          />
          <Erro mensagem={erro} />
          <Botao
            titulo={atual ? 'Salvar' : 'Incluir no programa'}
            onPress={() => salvar(numero)}
            carregando={ocupado}
            desativado={!valido}
          />
          <Botao titulo="Cancelar" variante="secundario" onPress={() => setAberto(false)} />
        </>
      ) : (
        <>
          <Erro mensagem={erro} />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={atual ? 'Alterar quantidade' : 'Dar brinde neste produto'}
                variante={atual ? 'secundario' : 'primario'}
                onPress={() => setAberto(true)}
              />
            </View>
            {atual ? (
              <View style={{ flex: 1 }}>
                <Botao
                  titulo="Tirar do programa"
                  variante="secundario"
                  carregando={ocupado}
                  onPress={() => salvar(null)}
                />
              </View>
            ) : null}
          </View>
        </>
      )}
    </Cartao>
  );
}
