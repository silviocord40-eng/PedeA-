import { router } from 'expo-router';
import { ActivityIndicator } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Tela } from '@/components/ui';
import { useSessao } from '@/lib/sessao';

export default function Inicio() {
  const { carregando, usuario, sair } = useSessao();

  if (carregando) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  if (!usuario) {
    return (
      <Tela>
        <ThemedText type="subtitle">PedeAí</ThemedText>
        <ThemedText themeColor="textSecondary">
          Delivery e pedidos na mesa dos restaurantes de Vila Velha.
        </ThemedText>
        <Botao titulo="Entrar com meu celular" onPress={() => router.push('/entrar')} />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Olá, {usuario.nome.split(' ')[0]}!</ThemedText>
      <Cartao>
        <ThemedText type="smallBold">Tem um restaurante?</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Cadastre sua loja e use o PedeAí grátis por 30 dias. Depois, R$ 89,00 por mês.
        </ThemedText>
        <Botao titulo="Meu restaurante" onPress={() => router.push('/restaurante')} />
      </Cartao>
      <Botao titulo="Sair" variante="secundario" onPress={sair} />
    </Tela>
  );
}
