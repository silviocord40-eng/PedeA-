import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { StatusPedido } from '@/lib/api';

const ETAPAS_DELIVERY: { status: StatusPedido; rotulo: string }[] = [
  { status: 'pago', rotulo: 'Pagamento confirmado' },
  { status: 'aceito', rotulo: 'Enviado para a cozinha' },
  { status: 'em_preparo', rotulo: 'Em preparo' },
  { status: 'pronto', rotulo: 'Pronto' },
  { status: 'em_rota', rotulo: 'Saiu para entrega' },
  { status: 'entregue', rotulo: 'Entregue' },
];

const ETAPAS_RETIRADA: { status: StatusPedido; rotulo: string }[] = [
  { status: 'pago', rotulo: 'Pagamento confirmado' },
  { status: 'aceito', rotulo: 'Enviado para a cozinha' },
  { status: 'em_preparo', rotulo: 'Em preparo' },
  { status: 'pronto', rotulo: 'Pronto para retirar' },
  { status: 'entregue', rotulo: 'Retirado' },
];

const ETAPAS_MESA: { status: StatusPedido; rotulo: string }[] = [
  { status: 'recebido', rotulo: 'Recebido' },
  { status: 'aceito', rotulo: 'Aceito pela cozinha' },
  { status: 'em_preparo', rotulo: 'Em preparo' },
  { status: 'pronto', rotulo: 'Pronto' },
  { status: 'servido', rotulo: 'Servido' },
];

/** Linha do tempo do pedido: o que já aconteceu fica marcado, a etapa atual fica em destaque. */
export function AcompanharPedido({
  modo,
  status,
  pagaNaEntrega = false,
}: {
  modo: 'delivery' | 'retirada' | 'mesa';
  status: StatusPedido;
  /** Dinheiro ou débito: o pedido começa como recebido, sem a etapa do pagamento. */
  pagaNaEntrega?: boolean;
}) {
  const tema = useTheme();
  let etapas = modo === 'delivery' ? ETAPAS_DELIVERY : modo === 'retirada' ? ETAPAS_RETIRADA : ETAPAS_MESA;
  if (pagaNaEntrega && modo !== 'mesa') {
    // Sem pagamento pelo app, o restaurante ainda confirma o pedido antes de ir para a cozinha.
    etapas = [
      { status: 'recebido', rotulo: 'Pedido enviado ao restaurante' },
      { status: 'aceito', rotulo: 'Aceito pelo restaurante' },
      ...etapas.slice(2),
    ];
  }
  const atual = etapas.findIndex((e) => e.status === status);

  return (
    <View accessibilityRole="list" style={{ gap: Spacing.two }}>
      {etapas.map((e, i) => {
        const feita = atual >= 0 && i <= atual;
        const agora = i === atual;
        return (
          <View
            key={e.status}
            style={estilos.linha}
            accessibilityLabel={`${e.rotulo}${agora ? ', agora' : feita ? ', feito' : ''}`}>
            <View
              style={[
                estilos.bolinha,
                {
                  borderColor: feita ? tema.primary : tema.border,
                  backgroundColor: feita ? tema.primary : 'transparent',
                },
                agora && estilos.bolinhaAtual,
              ]}
            />
            <ThemedText type={agora ? 'smallBold' : 'small'} themeColor={feita ? undefined : 'textSecondary'}>
              {e.rotulo}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  bolinha: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  bolinhaAtual: { width: 18, height: 18, borderRadius: 9 },
});
