import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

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
export function PedidosEmAndamento({ restauranteId }: { restauranteId: string }) {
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
      setPedidos(lista.filter((p) => p.restauranteId === restauranteId && !STATUS_FINAIS.includes(p.status)));
    } catch {
      // Sem a lista, a página da loja continua normal.
    }
  }, [token, usuario, restauranteId]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useIntervalo(carregar, 10000, pedidos.length > 0);

  if (pedidos.length === 0) return null;
  return (
    <>
      {pedidos.map((p) => {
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
                  : `✓ Pagamento confirmado · ${p.status === 'pago' ? 'aguardando o restaurante aceitar' : ROTULO_STATUS[p.status]}`}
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
