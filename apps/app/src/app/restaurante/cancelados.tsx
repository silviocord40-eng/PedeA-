import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type PedidoCancelado } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Tipo = 'todos' | PedidoCancelado['tipo'];

const ROTULO_TIPO: Record<PedidoCancelado['tipo'], string> = {
  cancelado: 'Cancelado',
  recusado: 'Recusado',
  excluido: 'Excluído',
};
const ROTULO_MODO: Record<PedidoCancelado['modo'], string> = {
  delivery: 'Delivery',
  retirada: 'Retirada',
  mesa: 'Mesa',
  balcao: 'Balcão',
};
const PERIODOS = [
  { valor: '7', rotulo: '7 dias' },
  { valor: '30', rotulo: '30 dias' },
  { valor: '90', rotulo: '90 dias' },
];

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Pedidos recusados, cancelados e excluídos: o dono vê o motivo, quem fez e quando. */
export default function CanceladosTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [dias, setDias] = useState('30');
  const [tipo, setTipo] = useState<Tipo>('todos');
  const [lista, setLista] = useState<PedidoCancelado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    setErro(null);
    try {
      setLista(await api<PedidoCancelado[]>(`/restaurantes/meu/pedidos/cancelados?dias=${dias}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, dias]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  const visiveis = lista?.filter((p) => tipo === 'todos' || p.tipo === tipo) ?? [];
  const quantos = (t: Tipo) => lista?.filter((p) => t === 'todos' || p.tipo === t).length ?? 0;

  return (
    <Tela>
      <ThemedText type="subtitle">Cancelados e excluídos</ThemedText>
      <ThemedText themeColor="textSecondary">
        O que saiu do painel, com o motivo, quem fez e quando. Só você vê esta lista.
      </ThemedText>
      <Pilulas opcoes={PERIODOS} valor={dias} aoEscolher={setDias} />
      <Pilulas
        opcoes={[
          { valor: 'todos' as Tipo, rotulo: `Todos (${quantos('todos')})` },
          { valor: 'cancelado', rotulo: `Cancelados (${quantos('cancelado')})` },
          { valor: 'recusado', rotulo: `Recusados (${quantos('recusado')})` },
          { valor: 'excluido', rotulo: `Excluídos (${quantos('excluido')})` },
        ]}
        valor={tipo}
        aoEscolher={setTipo}
      />
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista && visiveis.length === 0 ? (
        <ThemedText themeColor="textSecondary">Nenhum pedido neste período.</ThemedText>
      ) : null}
      {visiveis.map((p) => (
        <Cartao key={p.id}>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <ThemedText type="smallBold" style={{ flex: 1 }}>
              {p.comandaNumero ? `Comanda ${p.comandaNumero} · ` : ''}#{p.numero} · {ROTULO_MODO[p.modo]}
            </ThemedText>
            <ThemedText type="smallBold" style={{ color: p.tipo === 'excluido' ? tema.danger : tema.textSecondary }}>
              {ROTULO_TIPO[p.tipo]}
            </ThemedText>
          </View>
          <ThemedText type="small">
            {p.itens} · {formatarPreco(p.totalCentavos)}
          </ThemedText>
          <ThemedText type="small" style={{ fontWeight: 700 }}>
            {p.motivo ? `Motivo: ${p.motivo}` : 'Sem motivo informado'}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {p.quem ? `Por ${p.quem}, ` : ''}
            {dataHora(p.em)} · pedido de {dataHora(p.pedidoCriadoEm)}
          </ThemedText>
        </Cartao>
      ))}
    </Tela>
  );
}
