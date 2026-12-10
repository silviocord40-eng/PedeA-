import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme } from 'react-native';

// Fica atento desde o início ao aviso do navegador de que o atalho pode ser instalado.
import '@/lib/atalho';
import { CarrinhoProvider } from '@/lib/carrinho';
import { SessaoProvider } from '@/lib/sessao';

export default function Layout() {
  const esquema = useColorScheme();
  return (
    <SessaoProvider>
      <CarrinhoProvider>
        <ThemeProvider value={esquema === 'dark' ? DarkTheme : DefaultTheme}>
          <Stack>
            <Stack.Screen name="index" options={{ title: 'PedeAí' }} />
            <Stack.Screen name="entrar" options={{ title: 'Entrar' }} />
            <Stack.Screen name="restaurante/index" options={{ title: 'Meu restaurante' }} />
            <Stack.Screen name="restaurante/cadastro" options={{ title: 'Cadastrar restaurante' }} />
            <Stack.Screen name="restaurante/cardapio" options={{ title: 'Cardápio' }} />
            <Stack.Screen name="restaurante/item" options={{ title: 'Item do cardápio' }} />
            <Stack.Screen name="restaurante/fidelidade" options={{ title: 'Fidelidade' }} />
            <Stack.Screen name="fidelidade" options={{ title: 'Minha fidelidade' }} />
            <Stack.Screen name="restaurante/pedidos" options={{ title: 'Pedidos' }} />
            <Stack.Screen name="restaurante/mesas" options={{ title: 'Mesas' }} />
            <Stack.Screen name="restaurante/loja" options={{ title: 'Minha loja' }} />
            <Stack.Screen name="restaurante/funcionarios" options={{ title: 'Profissionais' }} />
            <Stack.Screen name="restaurante/clientes" options={{ title: 'Clientes' }} />
            <Stack.Screen name="restaurante/despesas" options={{ title: 'Despesas' }} />
            <Stack.Screen name="restaurante/fornecedores" options={{ title: 'Fornecedores' }} />
            <Stack.Screen name="restaurante/metricas" options={{ title: 'Relatórios gerenciais' }} />
            <Stack.Screen name="loja/[id]" options={{ title: 'Cardápio' }} />
            <Stack.Screen name="carrinho" options={{ title: 'Carrinho' }} />
            <Stack.Screen name="pedido/[id]" options={{ title: 'Acompanhar pedido' }} />
            <Stack.Screen name="pedidos" options={{ title: 'Meus pedidos' }} />
            <Stack.Screen name="mesa/[codigo]" options={{ title: 'Cardápio da mesa' }} />
            <Stack.Screen name="entregador" options={{ title: 'Entregas' }} />
            <Stack.Screen name="admin" options={{ title: 'Administração' }} />
          </Stack>
        </ThemeProvider>
      </CarrinhoProvider>
    </SessaoProvider>
  );
}
