import { router } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { LogoPedeAi } from '@/components/logo';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSessao } from '@/lib/sessao';

/**
 * Início do PedeAí. Não há lista de restaurantes: o cliente final chega pelo link
 * que cada restaurante divulga. Aqui entram o restaurante, o entregador e o administrador.
 */
export default function Inicio() {
  const { carregando, usuario } = useSessao();
  /** Quem trabalha no PedeAí: o administrador e o gestor (que só consulta). */
  const daEquipe = usuario?.papel === 'admin' || usuario?.papel === 'gestor';

  if (carregando) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  return (
    <Tela>
      <View style={{ paddingVertical: Spacing.three }}>
        <LogoPedeAi />
      </View>
      {usuario ? (
        <>
          <ThemedText type="subtitle">Olá, {usuario.nome.split(' ')[0]}!</ThemedText>
          {daEquipe ? <Botao titulo="Administração" onPress={() => router.push('/admin')} /> : null}
          {usuario.papel === 'gestor' ? null : (
            <Botao
              titulo="Meu restaurante"
              variante={daEquipe ? 'secundario' : 'primario'}
              onPress={() => router.push('/restaurante')}
            />
          )}
          {usuario.papel === 'funcionario' || usuario.papel === 'gestor' ? null : (
            <Botao titulo="Minhas entregas" variante="secundario" onPress={() => router.push('/entregador')} />
          )}
          <Botao titulo="Meus pedidos" variante="secundario" onPress={() => router.push('/pedidos')} />
          <Botao titulo="Minha fidelidade" variante="secundario" onPress={() => router.push('/fidelidade')} />
        </>
      ) : (
        <>
          <ThemedText type="subtitle" style={{ textAlign: 'center' }}>
            Pedidos online para o seu restaurante
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
            Seu cardápio num link para divulgar no WhatsApp e no Instagram, pedidos na mesa pelo QR Code, entregadores e
            métricas. 30 dias grátis; depois, R$ 89,00 por mês.
          </ThemedText>
          <Botao titulo="Entrar" onPress={() => router.push('/entrar')} />
          <Cartao>
            <ThemedText type="smallBold">Restaurante novo?</ThemedText>
            <Botao
              titulo="Cadastre seu restaurante"
              variante="secundario"
              onPress={() => router.push({ pathname: '/entrar', params: { perfil: 'restaurante', cadastro: 'sim' } })}
            />
          </Cartao>
        </>
      )}
    </Tela>
  );
}
