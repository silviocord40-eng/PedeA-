import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Mesa, ROTULO_SITUACAO_MESA, type SituacaoMesa } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Azul das mesas ocupadas, o mesmo do painel das mesas. */
const AZUL = '#3B82F6';

/**
 * Com o cardápio manual, o garçom faz o pedido pelo celular: escolhe a mesa aqui e, na tela seguinte,
 * marca os itens. O pedido vai para a cozinha e entra na comanda da mesa.
 */
export default function FazerPedidoTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [mesas, setMesas] = useState<Mesa[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const cor: Record<SituacaoMesa, string> = {
    livre: tema.success,
    em_andamento: tema.primary,
    ocupada: AZUL,
    pediu_conta: tema.danger,
  };

  // Recarrega ao voltar do lançamento, para a mesa já aparecer ocupada.
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<Mesa[]>('/restaurantes/meu/mesas', { token })
        .then((lista) => {
          setMesas(lista);
          setErro(null);
        })
        .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    }, [token]),
  );

  if (!mesas) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Escolha a mesa</ThemedText>
      <ThemedText themeColor="textSecondary">
        Toque na mesa e marque o que o cliente pediu. O pedido vai para a cozinha e entra na comanda da mesa.
      </ThemedText>
      <Erro mensagem={erro} />
      {mesas.length === 0 ? (
        <Cartao>
          <ThemedText type="small" themeColor="textSecondary">
            Nenhuma mesa cadastrada. Crie as mesas em Mesas e QR Code.
          </ThemedText>
          <Botao titulo="Cadastrar mesas" variante="secundario" onPress={() => router.push('/restaurante/mesas')} />
        </Cartao>
      ) : (
        <View style={estilos.grade}>
          {mesas.map((m) => (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={`Fazer pedido na mesa ${m.numero}: ${ROTULO_SITUACAO_MESA[m.situacao]}`}
              onPress={() =>
                router.push({ pathname: '/restaurante/lancar-pedido', params: { mesaId: m.id, numero: m.numero } })
              }
              style={({ pressed }) => [
                estilos.mesa,
                {
                  borderColor: cor[m.situacao],
                  backgroundColor: pressed ? tema.backgroundElement : tema.background,
                },
              ]}>
              <View style={[estilos.faixa, { backgroundColor: cor[m.situacao] }]} />
              <ThemedText type="subtitle" numberOfLines={1}>
                {m.numero}
              </ThemedText>
              <ThemedText type="small" style={{ color: cor[m.situacao], fontWeight: 700 }} numberOfLines={1}>
                {ROTULO_SITUACAO_MESA[m.situacao]}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {m.conta ? formatarPreco(m.conta.totalCentavos) : ' '}
              </ThemedText>
            </Pressable>
          ))}
        </View>
      )}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  mesa: {
    width: '31%',
    minWidth: 96,
    flexGrow: 1,
    maxWidth: '32%',
    minHeight: 96,
    borderRadius: 12,
    borderWidth: 1.5,
    padding: Spacing.two,
    paddingTop: Spacing.three,
    gap: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  faixa: { position: 'absolute', top: 0, left: 0, right: 0, height: 6 },
});
