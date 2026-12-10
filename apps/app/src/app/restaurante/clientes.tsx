import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type ClienteDaLoja, ErroApi } from '@/lib/api';
import { formatarPreco, mascaraCelular } from '@/lib/formatar';
import { ligar, verNoMapa } from '@/lib/mapa';
import { useExigirLogin } from '@/lib/use-exigir-login';

const data = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Clientes do restaurante: quem já fez pedido pelo link, com o total de clientes. */
export default function ClientesTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [busca, setBusca] = useState('');
  const [dados, setDados] = useState<{ total: number; clientes: ClienteDaLoja[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(
    async (termo: string) => {
      if (!token) return;
      try {
        const q = termo.trim() ? `?busca=${encodeURIComponent(termo.trim())}` : '';
        setDados(await api(`/restaurantes/meu/clientes${q}`, { token }));
        setErro(null);
      } catch (e) {
        setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      }
    },
    [token],
  );

  useEffect(() => {
    const t = setTimeout(() => carregar(busca), busca ? 300 : 0);
    return () => clearTimeout(t);
  }, [busca, carregar]);

  return (
    <Tela>
      <ThemedText type="subtitle">Clientes</ThemedText>
      <Cartao>
        <ThemedText type="small" themeColor="textSecondary">
          Total de clientes cadastrados
        </ThemedText>
        <ThemedText type="title">{dados ? dados.total : '…'}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Cada cliente entra na lista no primeiro pedido de delivery ou retirada pelo seu link.
        </ThemedText>
      </Cartao>
      <Campo rotulo="Buscar" placeholder="Nome ou celular" value={busca} onChangeText={setBusca} />
      <Erro mensagem={erro} />
      {!dados && !erro ? <ActivityIndicator /> : null}
      {dados && dados.clientes.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          {busca ? 'Nenhum cliente encontrado.' : 'Ainda não há clientes. Divulgue seu link de pedidos!'}
        </ThemedText>
      ) : null}
      {dados?.clientes.map((c) => (
        <Cartao key={c.id}>
          <ThemedText type="smallBold">{c.nome}</ThemedText>
          <Pressable accessibilityRole="link" onPress={() => ligar(c.telefone)}>
            <ThemedText type="small" style={{ color: tema.primary }}>
              📞 {mascaraCelular(c.telefone.replace('+55', ''))}
            </ThemedText>
          </Pressable>
          {c.endereco ? (
            <Pressable accessibilityRole="link" onPress={() => verNoMapa(c.endereco!, c)}>
              <ThemedText type="small" themeColor="textSecondary">
                📍 {c.endereco}
                {c.complemento ? ` · ${c.complemento}` : ''}
              </ThemedText>
            </Pressable>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.three }}>
            <ThemedText type="small">
              {c.pedidos} {c.pedidos === 1 ? 'pedido' : 'pedidos'}
            </ThemedText>
            <ThemedText type="small">{formatarPreco(c.gastoCentavos)} no total</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Último: {data(c.ultimoPedidoEm)}
            </ThemedText>
          </View>
        </Cartao>
      ))}
    </Tela>
  );
}
