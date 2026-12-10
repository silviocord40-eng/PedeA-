import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable } from 'react-native';

import { podeAvaliar } from '@/components/avaliar-pedido';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Pedido, ROTULO_STATUS } from '@/lib/api';
import { formatarData, formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

export default function MeusPedidos() {
  const { token } = useExigirLogin('cliente');
  const tema = useTheme();
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<Pedido[]>('/pedidos', { token })
        .then(setLista)
        .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    }, [token]),
  );

  return (
    <Tela>
      <ThemedText type="subtitle">Meus pedidos</ThemedText>
      <Botao titulo="Minha fidelidade" variante="secundario" onPress={() => router.push('/fidelidade')} />
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? <ThemedText themeColor="textSecondary">Você ainda não fez pedidos.</ThemedText> : null}
      {lista?.map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/pedido/[id]', params: { id: p.id } })}>
          <Cartao>
            <ThemedText type="smallBold">
              {p.restaurante} · #{p.numero}
            </ThemedText>
            <ThemedText type="small">{ROTULO_STATUS[p.status]}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {formatarData(p.criadoEm)} · {formatarPreco(p.totalCentavos)}
            </ThemedText>
            {p.codigoEntrega ? (
              <ThemedText type="small">
                Código de entrega:{' '}
                <ThemedText type="smallBold" style={{ color: tema.primary, letterSpacing: 2 }}>
                  {p.codigoEntrega}
                </ThemedText>
              </ThemedText>
            ) : null}
            {podeAvaliar(p) ? (
              <ThemedText type="small" style={{ color: tema.primary }}>
                {p.avaliacaoNota !== null && p.avaliacaoNota !== undefined
                  ? `Sua avaliação: ${p.avaliacaoNota}/10`
                  : 'Toque para avaliar o pedido (0 a 10)'}
              </ThemedText>
            ) : null}
          </Cartao>
        </Pressable>
      ))}
    </Tela>
  );
}
