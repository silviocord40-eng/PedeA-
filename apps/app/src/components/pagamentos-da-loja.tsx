import { Ionicons } from '@expo/vector-icons';
import { type Href, router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Recebimento } from '@/lib/api';
import { formatarData } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

const ROTA_CONTA: Href = '/restaurante/recebimento';

/**
 * Pagamentos, na tela Minha loja (só o dono): se o cliente paga pelo app, na entrega ou dos dois jeitos,
 * e a conta que recebe o dinheiro dos pedidos pagos pelo app.
 */
export function PagamentosDaLoja() {
  const { token } = useSessao();
  const [dados, setDados] = useState<Recebimento | null>(null);
  const [guia, setGuia] = useState<'conectar' | 'inicio' | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const chamar = useCallback(
    async (metodo: 'GET' | 'PATCH' | 'DELETE', corpo?: Record<string, boolean>) => {
      setErro(null);
      setOcupado(true);
      try {
        const r = await api<Recebimento>('/restaurantes/meu/recebimento', { metodo, token, corpo });
        setDados(r);
        // Voltou com a conta aberta: os passos para conectar dão lugar aos de como começar.
        if (r.formas.online) setGuia((g) => (g === 'conectar' ? 'inicio' : g));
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

  // Ao voltar da tela da conta, a situação já aparece atualizada.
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
        Escolha como o cliente paga os pedidos de entrega e retirada. Com as duas formas ligadas, ele escolhe na hora. O
        pedido da mesa continua sendo pago no caixa.
      </ThemedText>
      <Forma
        icone="storefront-outline"
        titulo="Pagar na entrega ou na retirada"
        descricao="Pix, cartão ou dinheiro, direto com a loja ou com o entregador."
        ligada={naEntrega}
        desativada={ocupado || (naEntrega && !online)}
        aoMudar={(v) => void chamar('PATCH', { naEntrega: v })}
      />
      <Forma
        icone="card-outline"
        titulo="Pagar pelo app"
        descricao={
          podeOnline
            ? 'Pix e cartão pelo link. O pedido chega para você quando o pagamento é confirmado.'
            : 'Pix e cartão pelo link. Abra a conta de recebimento para ligar.'
        }
        ligada={online}
        desativada={ocupado || (online && !naEntrega)}
        aoMudar={(v) => void mudarOnline(v)}
      />
      {online !== naEntrega ? (
        <ThemedText type="small" themeColor="textSecondary">
          Pelo menos uma forma precisa ficar ligada.
        </ThemedText>
      ) : null}

      {guia === 'conectar' && !podeOnline ? (
        <Guia titulo="Receba pelo app em 3 passos" aoFechar={() => setGuia(null)} fechar="Agora não">
          <Passo numero={1} titulo="Abra a conta de recebimento">
            Preencha os dados da loja no botão abaixo. Serve com CNPJ ou CPF. Se a loja já tem conta no Asaas, dá para
            usar a mesma.
          </Passo>
          <Passo numero={2} titulo="Ative pelo e-mail">
            O Asaas manda um convite para o e-mail informado. Crie a senha e envie os documentos pedidos.
          </Passo>
          <Passo numero={3} titulo="Cadastre a conta do seu banco">
            É para ela que você transfere o dinheiro das vendas, dentro do Asaas.
          </Passo>
          <Botao titulo="Abrir conta de recebimento" onPress={() => router.push(ROTA_CONTA)} />
        </Guia>
      ) : null}
      {guia === 'inicio' && online ? (
        <Guia titulo="Pagamento pelo app ligado!" aoFechar={() => setGuia(null)} fechar="Entendi">
          <Passo numero={1} titulo="Envie seu link aos clientes">
            O cliente monta o pedido, escolhe Pix ou cartão e paga na hora. O link está nesta mesma tela.
          </Passo>
          <Passo numero={2} titulo="Prepare só o que foi pago">
            O pedido pago pelo app só aparece no painel depois que o pagamento é confirmado.
          </Passo>
          <Passo numero={3} titulo="Acompanhe os recebimentos">
            Os Relatórios financeiros separam o que entrou por Pix, cartão e dinheiro.
          </Passo>
          <Passo numero={4} titulo="Se precisar cancelar">
            O valor pago pelo app volta sozinho para o cliente.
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
        mostrarAbrir={guia !== 'conectar'}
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
  mostrarAbrir,
}: {
  dados: Recebimento;
  ocupado: boolean;
  confirmar: boolean;
  aoPedirConfirmacao: (v: boolean) => void;
  aoDesconectar: () => void;
  mostrarAbrir: boolean;
}) {
  const tema = useTheme();
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="smallBold">Conta de recebimento</ThemedText>
      {dados.ativo ? (
        <>
          <ThemedText type="small" style={{ color: tema.success }}>
            ✓ Conectada{dados.conectadaEm ? ` desde ${formatarData(dados.conectadaEm)}` : ''}
          </ThemedText>
          {dados.email ? (
            <ThemedText type="small" themeColor="textSecondary">
              {dados.email}
            </ThemedText>
          ) : null}
          {confirmar ? (
            <>
              <ThemedText type="small" style={{ color: tema.danger }}>
                Desconectar a conta?{' '}
                {dados.exigeConta ? 'O cliente volta a pagar só na entrega ou na retirada. ' : ''}O que já foi pago
                continua na sua conta do Asaas.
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
            {dados.exigeConta
              ? 'O dinheiro cai direto na sua conta no Asaas. O Asaas cobra a tarifa dele por venda; o PedeAí não cobra nada a mais.'
              : 'O app está em modo de teste: os pagamentos são simulados e nada é cobrado. Você já pode deixar a conta pronta.'}
          </ThemedText>
          {mostrarAbrir ? (
            <Botao titulo="Abrir conta de recebimento" onPress={() => router.push(ROTA_CONTA)} />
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
