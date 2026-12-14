import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { ProgressoFidelidade } from '@/components/progresso-fidelidade';
import { ThemedText } from '@/components/themed-text';
import { Cartao } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Pedido, SaldoFidelidade } from '@/lib/api';
import { textoACaminho, textoFidelidade, useFidelidade } from '@/lib/fidelidade';

/**
 * Acompanhar o pedido: os produtos do pedido que estão no programa de fidelidade, com o cartão de carimbos
 * e quanto falta para o brinde. Atualiza em tempo real: na hora em que o cliente pede, as unidades aparecem
 * a caminho; quando o pedido é entregue, viram carimbos.
 */
export function FidelidadeDoPedido({ pedido }: { pedido: Pedido }) {
  const ativo = pedido.modo !== 'mesa' && pedido.status !== 'cancelado' && pedido.status !== 'recusado';
  const saldos = useFidelidade(ativo ? pedido.restauranteId : null);
  const ids = [...new Set(pedido.itens.filter((i) => i.itemId && !i.brinde).map((i) => i.itemId!))];
  const produtos = ids.map((id) => saldos[id]).filter((s): s is SaldoFidelidade => !!s);
  if (!ativo || produtos.length === 0) return null;
  return (
    <Cartao>
      <ThemedText type="smallBold">Sua fidelidade</ThemedText>
      {produtos.map((p) => (
        <Produto key={p.itemId} saldo={p} entregue={pedido.status === 'entregue'} />
      ))}
      <Pressable accessibilityRole="link" onPress={() => router.push('/fidelidade')}>
        <ThemedText type="linkPrimary">Ver minha fidelidade</ThemedText>
      </Pressable>
    </Cartao>
  );
}

function Produto({ saldo: p, entregue }: { saldo: SaldoFidelidade; entregue: boolean }) {
  const tema = useTheme();
  const aCaminho = textoACaminho(p);
  const texto = p.disponiveis
    ? `Prêmio conquistado: ${p.disponiveis} ${p.nome} grátis para usar no próximo pedido!`
    : aCaminho ??
      (entregue
        ? `Pedido entregue e carimbado! ${p.faltam === 1 ? 'Falta só 1' : `Faltam ${p.faltam}`} para o brinde.`
        : `${p.faltam === 1 ? 'Falta 1' : `Faltam ${p.faltam}`} para o brinde.`);
  return (
    <View style={{ gap: Spacing.one }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.one }}>
        <Ionicons name="gift-outline" size={18} color={tema.success} />
        <ThemedText type="small" style={{ flex: 1 }}>
          <ThemedText type="smallBold">{p.nome}</ThemedText> · {textoFidelidade(p.meta)}
        </ThemedText>
      </View>
      <ProgressoFidelidade meta={p.meta} progresso={p.progresso} ganhos={p.disponiveis} aCaminho={p.aCaminho} />
      <ThemedText accessibilityLiveRegion="polite" type="small" style={{ color: tema.success, fontWeight: 700 }}>
        {texto}
      </ThemedText>
    </View>
  );
}
