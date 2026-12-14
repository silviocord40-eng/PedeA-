import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ProgressoFidelidade } from '@/components/progresso-fidelidade';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type FidelidadeDaLoja, type SaldoFidelidade } from '@/lib/api';
import { textoACaminho, textoFidelidade } from '@/lib/fidelidade';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useMeusPedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/**
 * Minha fidelidade: o cliente acompanha, em cada loja, quanto já consumiu de cada produto do programa,
 * quanto falta para o prêmio e os prêmios já conquistados.
 */
export default function MinhaFidelidade() {
  const { token } = useExigirLogin('cliente');
  const [lojas, setLojas] = useState<FidelidadeDaLoja[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(() => {
    if (!token) return;
    api<FidelidadeDaLoja[]>('/fidelidade', { token })
      .then((l) => {
        setLojas(l);
        setErro(null);
      })
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [token]);
  useFocusEffect(carregar);
  // Em tempo real: ao fazer um pedido (ou quando ele é entregue), o cartão se atualiza na hora.
  useMeusPedidosAoVivo(token, carregar);

  const premios = lojas?.reduce((t, l) => t + l.produtos.reduce((s, p) => s + p.disponiveis, 0), 0) ?? 0;

  return (
    <Tela>
      <ThemedText type="subtitle">Minha fidelidade</ThemedText>
      <ThemedText themeColor="textSecondary">
        Acompanhe suas compras nos produtos com programa de fidelidade. Esta tela se atualiza sozinha: o que você
        pede aparece na hora, e conta quando o pedido de entrega ou retirada é entregue.
      </ThemedText>
      <Erro mensagem={erro} />
      {!lojas && !erro ? <ActivityIndicator /> : null}
      {premios > 0 ? <AvisoPremio quantidade={premios} /> : null}
      {lojas?.length === 0 ? (
        <Cartao>
          <ThemedText type="smallBold">Você ainda não participa de nenhum programa</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Nos cardápios, os produtos com o selo Fidelidade dão brinde: compre a quantidade indicada e ganhe 1 grátis.
          </ThemedText>
        </Cartao>
      ) : null}
      {lojas?.map((l) => (
        <View key={l.restauranteId} style={{ gap: Spacing.two }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            {l.logoUrl ? <Miniatura url={l.logoUrl} rotulo={l.restaurante} tamanho={36} redonda /> : null}
            <ThemedText type="smallBold" style={{ flex: 1, fontSize: 18 }}>
              {l.restaurante}
            </ThemedText>
          </View>
          {l.produtos.map((p) => (
            <Produto key={p.itemId} produto={p} />
          ))}
          {l.slug ? (
            <Botao
              titulo={`Fazer pedido em ${l.restaurante}`}
              variante="secundario"
              onPress={() => router.push({ pathname: '/r/[slug]', params: { slug: l.slug! } })}
            />
          ) : null}
        </View>
      ))}
    </Tela>
  );
}

function AvisoPremio({ quantidade }: { quantidade: number }) {
  const tema = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: tema.success,
        borderRadius: 16,
        padding: Spacing.three,
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.three,
      }}>
      <Ionicons name="trophy" size={36} color="#ffffff" />
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText type="smallBold" style={{ color: '#ffffff', fontSize: 18 }}>
          Parabéns! {quantidade === 1 ? 'Você ganhou um prêmio' : `Você ganhou ${quantidade} prêmios`}
        </ThemedText>
        <ThemedText type="small" style={{ color: '#ffffff' }}>
          Peça o produto e, no carrinho, escolha usar o brinde. Ele sai de graça.
        </ThemedText>
      </View>
    </View>
  );
}

function Produto({ produto: p }: { produto: SaldoFidelidade }) {
  const tema = useTheme();
  const ganhou = p.disponiveis > 0;
  // Com prêmio a usar, o cartão aparece completo; o que já conta para o próximo vai no texto.
  const completo = ganhou;
  return (
    <View
      style={{
        borderWidth: ganhou ? 2 : 1,
        borderColor: ganhou ? tema.success : tema.border,
        borderRadius: 16,
        padding: Spacing.three,
        gap: Spacing.two,
        backgroundColor: ganhou ? tema.success + '14' : tema.background,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        <Miniatura url={p.fotoUrl} rotulo={p.nome} tamanho={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="smallBold">{p.nome}</ThemedText>
          <ThemedText type="small" style={{ color: tema.success, fontWeight: 700 }}>
            {textoFidelidade(p.meta)}
          </ThemedText>
        </View>
      </View>
      {ganhou ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
          <Ionicons name="gift" size={22} color={tema.success} />
          <ThemedText type="smallBold" style={{ color: tema.success, flex: 1 }}>
            Prêmio conquistado: {p.disponiveis} {p.nome} grátis para usar!
          </ThemedText>
        </View>
      ) : null}
      <ProgressoFidelidade
        meta={p.meta}
        progresso={p.progresso}
        ganhos={p.disponiveis}
        aCaminho={p.aCaminho}
        tamanho={28}
      />
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <Numero rotulo="Você consumiu" valor={`${completo ? p.meta : p.progresso} de ${p.meta}`} />
        <Numero
          rotulo={completo ? 'Falta para o prêmio' : 'Faltam para o prêmio'}
          valor={completo ? 'Nada! Prêmio liberado' : `${p.faltam} ${p.faltam === 1 ? 'unidade' : 'unidades'}`}
        />
      </View>
      {p.aCaminho ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
          <Ionicons name="time-outline" size={20} color={tema.success} />
          <ThemedText type="small" style={{ color: tema.success, fontWeight: 700, flex: 1 }}>
            {textoACaminho(p)}
          </ThemedText>
        </View>
      ) : null}
      {completo && p.progresso ? (
        <ThemedText type="small" themeColor="textSecondary">
          Você já tem {p.progresso} de {p.meta} contando para o próximo prêmio.
        </ThemedText>
      ) : null}
    </View>
  );
}

function Numero({ rotulo, valor }: { rotulo: string; valor: string }) {
  const tema = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: tema.backgroundElement, borderRadius: 12, padding: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        {rotulo}
      </ThemedText>
      <ThemedText type="smallBold" style={{ fontSize: 18 }}>
        {valor}
      </ThemedText>
    </View>
  );
}
