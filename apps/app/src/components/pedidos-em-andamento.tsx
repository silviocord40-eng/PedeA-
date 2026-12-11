import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';

import { podeAvaliar } from '@/components/avaliar-pedido';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Pedido, pagaNaEntrega, ROTULO_STATUS, STATUS_FINAIS } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useIntervalo } from '@/lib/use-intervalo';

/**
 * No link da loja: quem já fez um pedido que ainda não terminou vê o status dele e o botão para acompanhar.
 * Se o pagamento ainda não caiu, o botão leva para pagar.
 */
export function PedidosEmAndamento({
  restauranteId,
  parte = 'andamento',
}: {
  restauranteId: string;
  /** "andamento": pedidos que ainda não terminaram; "avaliar": os que chegaram e falta avaliar. */
  parte?: 'andamento' | 'avaliar';
}) {
  const { token, usuario } = useSessao();
  const tema = useTheme();
  const [pedidos, setPedidos] = useState<Pedido[]>([]);

  const carregar = useCallback(async () => {
    if (!token || !usuario) {
      setPedidos([]);
      return;
    }
    try {
      const lista = await api<Pedido[]>('/pedidos', { token });
      setPedidos(
        lista.filter(
          (p) =>
            p.restauranteId === restauranteId &&
            (parte === 'avaliar' ? faltaAvaliar(p) : !STATUS_FINAIS.includes(p.status)),
        ),
      );
    } catch {
      // Sem a lista, a página da loja continua normal.
    }
  }, [token, usuario, restauranteId, parte]);

  // Recarrega sempre que o cliente volta para a loja: assim, depois de avaliar, o pedido some daqui
  // (e continua em Meus pedidos).
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );
  // Só confere de novo enquanto há pedido em andamento (o que só espera avaliação não muda sozinho).
  useIntervalo(carregar, 10000, pedidos.some((p) => !STATUS_FINAIS.includes(p.status)));

  if (pedidos.length === 0) return null;
  return (
    <>
      {pedidos.map((p) => {
        if (STATUS_FINAIS.includes(p.status)) {
          return (
            <Cartao key={p.id}>
              <ThemedText type="smallBold">Seu pedido #{p.numero} chegou</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Que nota de 0 a 10 você dá para ele? Sua avaliação ajuda a loja a melhorar.
              </ThemedText>
              <Botao
                titulo="Avaliar pedido"
                onPress={() => router.push({ pathname: '/pedido/[id]', params: { id: p.id } })}
              />
            </Cartao>
          );
        }
        const pagar = p.status === 'aguardando_pagamento';
        const naEntrega = pagaNaEntrega(p.formaPagamento);
        return (
          <Cartao key={p.id}>
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <ThemedText type="smallBold" style={{ flex: 1 }}>
                Seu pedido #{p.numero}
              </ThemedText>
              <ThemedText type="small">{formatarPreco(p.totalCentavos)}</ThemedText>
            </View>
            <ThemedText style={{ color: pagar ? tema.textSecondary : tema.success }}>
              {pagar
                ? 'Aguardando o pagamento'
                : naEntrega
                  ? `${ROTULO_STATUS[p.status]} · você paga na entrega`
                  : `✓ Pagamento confirmado · ${p.status === 'pago' ? 'indo para a cozinha' : ROTULO_STATUS[p.status]}`}
            </ThemedText>
            {p.codigoEntrega && !pagar ? (
              <ThemedText>
                Código de entrega:{' '}
                <ThemedText type="smallBold" style={{ color: tema.primary, fontSize: 20, letterSpacing: 4 }}>
                  {p.codigoEntrega}
                </ThemedText>
              </ThemedText>
            ) : null}
            <Botao
              titulo={pagar ? 'Pagar o pedido' : 'Acompanhar pedido'}
              onPress={() => router.push({ pathname: '/pedido/[id]', params: { id: p.id } })}
            />
          </Cartao>
        );
      })}
    </>
  );
}

/** Pedido entregue nos últimos 2 dias que o cliente ainda não avaliou. */
function faltaAvaliar(p: Pedido) {
  return podeAvaliar(p) && p.avaliacaoNota == null && Date.now() - new Date(p.criadoEm).getTime() < 2 * 24 * 3600 * 1000;
}
