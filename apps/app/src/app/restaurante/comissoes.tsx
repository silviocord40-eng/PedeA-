import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Filtro, Numero } from '@/components/painel';
import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ErroApi, type MinhasComissoes } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { intervalo, type Periodo, PERIODOS } from '@/lib/periodo';
import { useExigirLogin } from '@/lib/use-exigir-login';

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const porcento = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** "2026-12-17T19:30:00Z" → "17/12 16:30" (hora do celular). */
function quando(iso: string) {
  const d = new Date(iso);
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

/** Tela do garçom: a comissão de cada pedido de mesa dele e o total a receber no período. */
export default function MinhasComissoesTela() {
  const { token } = useExigirLogin();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [dados, setDados] = useState<MinhasComissoes | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    const { de, ate } = intervalo(periodo);
    setCarregando(true);
    setErro(null);
    try {
      setDados(await api<MinhasComissoes>(`/restaurantes/meu/minhas-comissoes?de=${de}&ate=${ate}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setCarregando(false);
    }
  }, [token, periodo]);

  // Recarrega ao trocar o período e ao voltar para a tela.
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  return (
    <Tela>
      <ThemedText type="subtitle">Minhas comissões</ThemedText>
      <Filtro opcoes={PERIODOS} valor={periodo} aoMudar={setPeriodo} rotulo="Período" />
      <Erro mensagem={erro} />
      {!dados && !erro ? <ActivityIndicator /> : null}

      {dados && !dados.ativa ? (
        <ThemedText themeColor="textSecondary">O restaurante não está trabalhando com comissão dos garçons.</ThemedText>
      ) : null}

      {dados && dados.ativa ? (
        <View style={{ gap: Spacing.three, opacity: carregando ? 0.5 : 1 }}>
          <View style={estilos.grade}>
            <Numero
              rotulo="Total a receber"
              valor={formatarPreco(dados.resumo.totalCentavos)}
              nota={plural(dados.resumo.pedidos, 'pedido', 'pedidos')}
            />
            <Numero
              rotulo="Vendas nas suas mesas"
              valor={formatarPreco(dados.resumo.vendasCentavos)}
              nota={dados.percentualAtual ? `sua comissão hoje: ${porcento(dados.percentualAtual)}` : undefined}
            />
          </View>

          <Cartao>
            <ThemedText type="smallBold">Comissão de cada pedido</ThemedText>
            {dados.comissoes.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Nenhum pedido de mesa seu no período.
              </ThemedText>
            ) : (
              <View style={{ gap: Spacing.one }}>
                <View style={estilos.linha}>
                  <ThemedText type="smallBold" style={{ flex: 2 }}>
                    Pedido
                  </ThemedText>
                  <ThemedText type="smallBold" style={estilos.num}>
                    Venda
                  </ThemedText>
                  <ThemedText type="smallBold" style={estilos.num}>
                    Comissão
                  </ThemedText>
                </View>
                {dados.comissoes.map((c) => (
                  <View key={c.pedidoId} style={estilos.linha}>
                    <View style={{ flex: 2 }}>
                      <ThemedText type="small">
                        #{c.numero}
                        {c.mesa ? ` · Mesa ${c.mesa}` : ''}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {quando(c.criadoEm)} · {porcento(c.percentual)}
                      </ThemedText>
                    </View>
                    <ThemedText type="small" style={estilos.num}>
                      {formatarPreco(c.vendasCentavos)}
                    </ThemedText>
                    <ThemedText type="small" style={estilos.num}>
                      {formatarPreco(c.comissaoCentavos)}
                    </ThemedText>
                  </View>
                ))}
                <View style={estilos.linha}>
                  <ThemedText type="smallBold" style={{ flex: 3 }}>
                    Total a receber
                  </ThemedText>
                  <ThemedText type="smallBold" style={estilos.num}>
                    {formatarPreco(dados.resumo.totalCentavos)}
                  </ThemedText>
                </View>
              </View>
            )}
          </Cartao>
        </View>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  linha: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  num: { flex: 1, textAlign: 'right' },
});
