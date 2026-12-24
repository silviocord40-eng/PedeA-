import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Linking, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Recebimento } from '@/lib/api';
import { formatarData, formatarPreco } from '@/lib/formatar';
import { irPara } from '@/lib/ir-para';
import { useSessao } from '@/lib/sessao';

const CRIAR_CONTA = 'https://www.mercadopago.com.br/conta';

/**
 * Pagamentos, na tela Minha loja (só o dono): se o cliente paga pelo app, na entrega ou dos dois jeitos,
 * e a conta do Mercado Pago que recebe o dinheiro dos pedidos pagos pelo app.
 */
export function PagamentosDaLoja() {
  const { token } = useSessao();
  const [dados, setDados] = useState<Recebimento | null>(null);
  // "inicio" na volta do Mercado Pago, com a conta recém-conectada.
  const params = useLocalSearchParams<{ guia?: string }>();
  const [guia, setGuia] = useState<'conectar' | 'inicio' | null>(params.guia === 'inicio' ? 'inicio' : null);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const tema = useTheme();

  const chamar = useCallback(
    async (metodo: 'GET' | 'PATCH' | 'DELETE', corpo?: Record<string, boolean>) => {
      setErro(null);
      setOcupado(true);
      try {
        const r = await api<Recebimento>('/restaurantes/meu/recebimento', { metodo, token, corpo });
        setDados(r);
        return r;
      } catch (e) {
        setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
        return null;
      } finally {
        setOcupado(false);
      }
    },
    [token],
  );

  useFocusEffect(
    useCallback(() => {
      if (token) void chamar('GET');
    }, [token, chamar]),
  );

  if (!dados) {
    return (
      <Cartao>
        <ThemedText type="smallBold">Pagamentos</ThemedText>
        {erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}
      </Cartao>
    );
  }

  const { online, naEntrega } = dados.formas;
  const podeOnline = dados.ativo || !dados.exigeConta;

  async function mudarOnline(ligar: boolean) {
    if (ligar && !podeOnline) {
      setGuia('conectar');
      return;
    }
    const r = await chamar('PATCH', { online: ligar });
    if (r) setGuia(ligar ? 'inicio' : null);
  }

  /** Leva o dono ao Mercado Pago para autorizar a conta; ele volta em /restaurante/mercado-pago. */
  async function conectar() {
    setErro(null);
    setOcupado(true);
    try {
      irPara((await api<{ url: string }>('/restaurantes/meu/recebimento/conectar', { metodo: 'POST', token })).url);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
    setOcupado(false);
  }

  async function desconectar() {
    const r = await chamar('DELETE');
    if (r) {
      setConfirmar(false);
      setGuia(null);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Pagamentos</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Marque como o cliente paga os pedidos de entrega e retirada. Com as duas formas marcadas, ele escolhe na hora. O
        pedido da mesa continua sendo pago no caixa.
      </ThemedText>
      <Forma
        icone="storefront-outline"
        titulo="Pagar na entrega ou na retirada"
        descricao="Pix, cartão ou dinheiro, direto com a loja ou com o entregador."
        ligada={naEntrega}
        desativada={ocupado}
        aoMudar={(v) => void chamar('PATCH', { naEntrega: v })}
      />
      <Forma
        icone="card-outline"
        titulo="Pagar pelo app"
        descricao={
          podeOnline
            ? 'Pix e cartão pelo link. O pedido chega para você quando o pagamento é confirmado.'
            : 'Pix e cartão pelo link. Conecte sua conta do Mercado Pago para ligar.'
        }
        ligada={online}
        desativada={ocupado || (!podeOnline && !dados.disponivel)}
        aoMudar={(v) => void mudarOnline(v)}
      />
      {!online && !naEntrega ? (
        <ThemedText type="small" style={{ color: tema.danger }}>
          Nenhuma forma marcada: o cliente ainda não consegue fechar pedidos de entrega e retirada. Marque pelo menos uma.
        </ThemedText>
      ) : null}

      {guia === 'conectar' && !podeOnline ? (
        <Guia titulo="Receba pelo app em 3 passos" aoFechar={() => setGuia(null)} fechar="Agora não">
          <Passo numero={1} titulo="Tenha uma conta no Mercado Pago">
            Serve com CPF ou CNPJ. Se você já compra no Mercado Livre, pode usar a mesma conta.
          </Passo>
          <Botao
            titulo="Ainda não tenho conta"
            variante="secundario"
            onPress={() => void Linking.openURL(CRIAR_CONTA)}
          />
          <Passo numero={2} titulo="Cadastre uma chave Pix nela">
            No app do Mercado Pago: Pix, Suas chaves, Cadastrar chave. Pode ser a chave aleatória. Sem ela, o cliente só
            consegue pagar com cartão.
          </Passo>
          <Passo numero={3} titulo="Conecte a conta ao PedeAí">
            Toque no botão abaixo, entre na sua conta e autorize. O pagamento pelo app liga sozinho.
          </Passo>
          <Botao titulo="Conectar Mercado Pago" carregando={ocupado} onPress={() => void conectar()} />
        </Guia>
      ) : null}
      {guia === 'inicio' && online ? (
        <Guia titulo="Pagamento pelo app ligado!" aoFechar={() => setGuia(null)} fechar="Entendi">
          <Passo numero={1} titulo="Envie seu link aos clientes">
            O cliente monta o pedido e paga na hora, com Pix ou cartão. O link está em Minha loja.
          </Passo>
          <Passo numero={2} titulo="Prepare só o que foi pago">
            O pedido pago pelo app só aparece no painel depois que o pagamento é confirmado.
          </Passo>
          <Passo numero={3} titulo="Acompanhe os recebimentos">
            Os Relatórios financeiros separam o que entrou por Pix e cartão. O dinheiro fica na sua conta do Mercado
            Pago, e você transfere para o seu banco quando quiser.
          </Passo>
          <Passo numero={4} titulo="Deixe um saldo para devoluções">
            Se um pedido pago for cancelado, o valor volta sozinho para o cliente, saindo do seu saldo no Mercado Pago.
          </Passo>
        </Guia>
      ) : null}
      {online && guia === null ? (
        <Botao titulo="Como funciona o pagamento pelo app" variante="secundario" onPress={() => setGuia('inicio')} />
      ) : null}

      <Conta
        dados={dados}
        ocupado={ocupado}
        confirmar={confirmar}
        aoPedirConfirmacao={setConfirmar}
        aoDesconectar={() => void desconectar()}
        aoConectar={() => (dados.conta ? void conectar() : setGuia('conectar'))}
        mostrarConectar={guia !== 'conectar'}
      />
      <Erro mensagem={erro} />
    </Cartao>
  );
}

function Forma({
  icone,
  titulo,
  descricao,
  ligada,
  desativada,
  aoMudar,
}: {
  icone: keyof typeof Ionicons.glyphMap;
  titulo: string;
  descricao: string;
  ligada: boolean;
  desativada: boolean;
  aoMudar: (v: boolean) => void;
}) {
  const tema = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.two,
        padding: Spacing.two,
        borderWidth: 1,
        borderColor: tema.border,
        borderRadius: 12,
      }}>
      <Ionicons name={icone} size={22} color={tema.primary} />
      <View style={{ flex: 1 }}>
        <ThemedText type="smallBold">{titulo}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {descricao}
        </ThemedText>
      </View>
      <Switch
        accessibilityLabel={titulo}
        value={ligada}
        disabled={desativada}
        onValueChange={aoMudar}
        trackColor={{ true: tema.primary, false: tema.border }}
        thumbColor="#ffffff"
      />
    </View>
  );
}

function Conta({
  dados,
  ocupado,
  confirmar,
  aoPedirConfirmacao,
  aoDesconectar,
  aoConectar,
  mostrarConectar,
}: {
  dados: Recebimento;
  ocupado: boolean;
  confirmar: boolean;
  aoPedirConfirmacao: (v: boolean) => void;
  aoDesconectar: () => void;
  aoConectar: () => void;
  mostrarConectar: boolean;
}) {
  const tema = useTheme();
  const { conta, estornosPendentes } = dados;
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">Conta do Mercado Pago</ThemedText>
      {conta ? (
        <>
          <ThemedText type="small" style={{ color: conta.precisaReconectar ? tema.danger : tema.success }}>
            {conta.precisaReconectar
              ? 'Conexão perdida. O Mercado Pago recusou o acesso, e o pagamento pelo app fica fora do link até você conectar de novo.'
              : `✓ Conectada desde ${formatarData(conta.conectadaEm)}`}
          </ThemedText>
          {conta.nome ? (
            <ThemedText type="small" themeColor="textSecondary">
              {conta.nome}
              {conta.teste ? ' · modo de teste, nada é cobrado' : ''}
            </ThemedText>
          ) : null}
          {estornosPendentes.map((e) => (
            <ThemedText key={e.numero} type="small" style={{ color: tema.danger }}>
              Falta devolver {formatarPreco(e.valorCentavos)} do pedido #{e.numero}. {e.motivo ?? ''} Tentamos de novo
              sozinhos.
            </ThemedText>
          ))}
          {conta.precisaReconectar ? (
            <Botao titulo="Conectar de novo" carregando={ocupado} onPress={aoConectar} />
          ) : null}
          {confirmar ? (
            <>
              <ThemedText type="small" style={{ color: tema.danger }}>
                Desconectar o Mercado Pago?{' '}
                {dados.formas.naEntrega
                  ? 'O cliente passa a pagar só na entrega ou na retirada.'
                  : 'Você fica sem nenhuma forma de pagamento, e o cliente não consegue fechar pedidos até você marcar uma.'}{' '}
                O que já foi pago continua na sua conta.
              </ThemedText>
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <View style={{ flex: 1 }}>
                  <Botao
                    titulo="Voltar"
                    variante="secundario"
                    desativado={ocupado}
                    onPress={() => aoPedirConfirmacao(false)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Sim, desconectar" carregando={ocupado} onPress={aoDesconectar} />
                </View>
              </View>
            </>
          ) : (
            <Botao titulo="Desconectar" variante="secundario" onPress={() => aoPedirConfirmacao(true)} />
          )}
        </>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {!dados.exigeConta
              ? 'O app está em modo de teste: os pagamentos são simulados e nada é cobrado.'
              : dados.disponivel
                ? 'O dinheiro cai direto na sua conta. O Mercado Pago cobra a taxa dele por venda; o PedeAí não cobra nada a mais.'
                : 'O pagamento pelo app está quase pronto. Em breve você poderá conectar sua conta aqui.'}
          </ThemedText>
          {dados.disponivel && mostrarConectar ? (
            <Botao titulo="Conectar Mercado Pago" onPress={aoConectar} />
          ) : null}
        </>
      )}
    </View>
  );
}

function Guia({
  titulo,
  children,
  fechar,
  aoFechar,
}: {
  titulo: string;
  children: ReactNode;
  fechar: string;
  aoFechar: () => void;
}) {
  const tema = useTheme();
  return (
    <View
      style={{
        gap: Spacing.two,
        padding: Spacing.three,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tema.primary,
        backgroundColor: tema.background,
      }}>
      <ThemedText type="smallBold">{titulo}</ThemedText>
      {children}
      <Botao titulo={fechar} variante="secundario" onPress={aoFechar} />
    </View>
  );
}

function Passo({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  const tema = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: Spacing.two }}>
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: tema.primary,
        }}>
        <ThemedText type="smallBold" style={{ color: '#ffffff' }}>
          {numero}
        </ThemedText>
      </View>
      <View style={{ flex: 1 }}>
        <ThemedText type="smallBold">{titulo}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {children}
        </ThemedText>
      </View>
    </View>
  );
}
