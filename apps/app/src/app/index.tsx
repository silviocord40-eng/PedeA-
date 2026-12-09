import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Loja } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

export default function Inicio() {
  const { carregando, usuario, sair } = useSessao();
  const tema = useTheme();
  const [lojas, setLojas] = useState<Loja[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api<Loja[]>('/lojas')
        .then(setLojas)
        .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    }, []),
  );

  if (carregando) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">{usuario ? `Olá, ${usuario.nome.split(' ')[0]}!` : 'PedeAí'}</ThemedText>
      <ThemedText themeColor="textSecondary">Delivery e pedidos na mesa dos restaurantes de Vila Velha.</ThemedText>
      {!usuario ? <Botao titulo="Entrar com meu celular" onPress={() => router.push('/entrar')} /> : null}

      <ThemedText type="smallBold">Restaurantes</ThemedText>
      <Erro mensagem={erro} />
      {!lojas && !erro ? <ActivityIndicator /> : null}
      {lojas?.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nenhum restaurante disponível ainda.
        </ThemedText>
      ) : null}
      {lojas?.map((l) => (
        <Pressable
          key={l.id}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/loja/[id]', params: { id: l.id } })}>
          <Cartao>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
              <Miniatura url={l.logoUrl} rotulo={l.nome} tamanho={56} />
              <View style={{ flex: 1, gap: Spacing.half }}>
                <ThemedText type="smallBold">{l.nome}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {l.endereco}
                </ThemedText>
                <ThemedText type="small" style={{ color: l.aberto ? tema.success : tema.textSecondary }}>
                  {l.aberto
                    ? l.aceitaDelivery
                      ? `Aberto · entrega ${l.taxaEntregaCentavos ? formatarPreco(l.taxaEntregaCentavos) : 'grátis'}`
                      : 'Aberto · só no salão'
                    : 'Fechado agora'}
                </ThemedText>
              </View>
            </View>
          </Cartao>
        </Pressable>
      ))}

      {usuario ? (
        <>
          <Botao titulo="Meus pedidos" variante="secundario" onPress={() => router.push('/pedidos')} />
          <Botao titulo="Sou entregador" variante="secundario" onPress={() => router.push('/entregador')} />
          {usuario.papel === 'admin' ? (
            <Botao titulo="Administração" variante="secundario" onPress={() => router.push('/admin')} />
          ) : null}
          <Cartao>
            <ThemedText type="smallBold">Tem um restaurante?</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Cadastre sua loja e use o PedeAí grátis por 30 dias. Depois, R$ 89,00 por mês.
            </ThemedText>
            <Botao titulo="Meu restaurante" onPress={() => router.push('/restaurante')} />
          </Cartao>
          <Botao titulo="Sair" variante="secundario" onPress={sair} />
        </>
      ) : null}
    </Tela>
  );
}
