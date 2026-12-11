import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { api, pagaNaEntrega, type MeuRestaurante, type Pedido } from '@/lib/api';
import { avisar } from '@/lib/avisar';
import { formatarPreco } from '@/lib/formatar';
import { pushAtivo } from '@/lib/notificacoes';
import { useSessao } from '@/lib/sessao';
import { useIntervalo } from '@/lib/use-intervalo';
import { usePedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/** Pago pelo app: vai direto para a cozinha, sem o restaurante aceitar. */
const pagoPeloApp = (p: Pedido) => p.modo !== 'mesa' && !pagaNaEntrega(p.formaPagamento);

/**
 * Pedido novo, ainda sem ninguém mexer: o que espera o aceite (mesa e pagamento na entrega)
 * e o pago pelo app que acabou de ir para a cozinha.
 */
const novo = (p: Pedido) =>
  p.status === 'pago' || p.status === 'recebido' || (p.status === 'aceito' && pagoPeloApp(p));

function titulo(p: Pedido) {
  if (p.modo === 'mesa') return `Pedido novo na mesa #${p.numero}`;
  if (p.modo === 'retirada') return `Pedido para retirar #${p.numero}`;
  return `Delivery novo #${p.numero}`;
}

function corpo(p: Pedido) {
  const quem = p.modo === 'mesa' ? (p.nomeCliente ?? 'Pedido da mesa') : (p.enderecoEntrega ?? p.nomeCliente ?? 'Cliente');
  return `${quem} · ${formatarPreco(p.totalCentavos)}`;
}

/**
 * Fica ligado em todas as telas enquanto o dono ou um profissional que cuida dos pedidos está logado:
 * quando chega pedido de delivery, retirada ou mesa, toca um som, mostra a notificação do navegador
 * e deixa um aviso no topo da tela até alguém aceitar o pedido (ou, no pago pelo app, até começar o preparo).
 */
export function AlertaPedidos() {
  const { token, usuario } = useSessao();
  const daLoja = usuario?.papel === 'restaurante' || usuario?.papel === 'funcionario';
  /** Token da sessão em que a pessoa pode ver os pedidos; ao sair ou trocar de conta, o aviso desliga. */
  const [liberadoPara, setLiberadoPara] = useState<string | null>(null);
  const ativo = !!token && daLoja && liberadoPara === token;
  const [novos, setNovos] = useState<Pedido[]>([]);
  const conhecidos = useRef<Set<string> | null>(null);
  const caminho = usePathname();
  const insets = useSafeAreaInsets();

  // Só quem pode ver os pedidos recebe o aviso (o dono sempre).
  useEffect(() => {
    conhecidos.current = null;
    if (!token || !daLoja) return;
    let cancelado = false;
    api<MeuRestaurante>('/restaurantes/meu', { token })
      .then((r) => {
        if (cancelado) return;
        setNovos([]);
        setLiberadoPara(r.acesso.dono || r.acesso.areas.includes('pedidos') ? token : null);
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [token, daLoja]);

  const conferir = useCallback(async () => {
    if (!token) return;
    try {
      const lista = await api<Pedido[]>('/restaurantes/meu/pedidos', { token });
      const esperando = lista.filter(novo);
      // Na primeira conferência só anota o que já estava lá: avisa apenas o que chegar depois.
      const chegaram = conhecidos.current ? esperando.filter((p) => !conhecidos.current!.has(p.id)) : [];
      conhecidos.current = new Set([...(conhecidos.current ?? []), ...esperando.map((p) => p.id)]);

      // Com o push ligado no celular, a notificação do sistema já avisou: aqui fica só o aviso na tela.
      if (chegaram.length && !pushAtivo()) {
        const [primeiro] = chegaram;
        avisar(
          chegaram.length > 1 ? `${chegaram.length} pedidos novos` : titulo(primeiro),
          chegaram.length > 1 ? chegaram.map(titulo).join(' · ') : corpo(primeiro),
          { som: true },
        );
      }
      // O aviso na tela some quando o pedido é aceito (o pago pelo app, quando começa o preparo), recusado ou cancelado.
      const ids = new Set(esperando.map((p) => p.id));
      setNovos((atual) => [...atual.filter((p) => ids.has(p.id)), ...chegaram]);
    } catch {
      // Sem conexão: tenta de novo na próxima conferência.
    }
  }, [token]);
  useEffect(() => {
    if (ativo) conferir();
  }, [ativo, conferir]);

  const aoVivo = usePedidosAoVivo(ativo ? token : null, conferir);
  useIntervalo(conferir, aoVivo ? 60000 : 15000, ativo);

  if (!ativo || novos.length === 0) return null;
  const naTelaDePedidos = caminho === '/restaurante/pedidos';
  const [p] = novos;
  return (
    <View pointerEvents="box-none" style={[estilos.camada, { top: insets.top + Spacing.two }]}>
      <View style={estilos.aviso}>
        <Pressable
          accessibilityRole="button"
          style={{ flex: 1 }}
          onPress={() => {
            if (!naTelaDePedidos) router.push('/restaurante/pedidos');
            setNovos([]);
          }}>
          <ThemedText type="smallBold" style={estilos.texto}>
            🔔 {novos.length > 1 ? `${novos.length} pedidos novos esperando` : titulo(p)}
          </ThemedText>
          <ThemedText type="small" style={estilos.texto}>
            {novos.length > 1
              ? 'Toque para ver'
              : `${corpo(p)} · ${p.status === 'aceito' ? 'pago, já na cozinha' : naTelaDePedidos ? 'aceite abaixo' : 'toque para ver'}`}
          </ThemedText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Fechar aviso" hitSlop={12} onPress={() => setNovos([])}>
          <ThemedText style={estilos.texto}>✕</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  camada: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: Spacing.three },
  aviso: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: 14,
    backgroundColor: '#EA580C',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  texto: { color: '#fff' },
});
