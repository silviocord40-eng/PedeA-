import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme } from 'react-native';

import { SessaoProvider } from '@/lib/sessao';

export default function Layout() {
  const esquema = useColorScheme();
  return (
    <SessaoProvider>
      <ThemeProvider value={esquema === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack>
          <Stack.Screen name="index" options={{ title: 'PedeAí' }} />
          <Stack.Screen name="entrar" options={{ title: 'Entrar' }} />
          <Stack.Screen name="restaurante/index" options={{ title: 'Meu restaurante' }} />
          <Stack.Screen name="restaurante/cadastro" options={{ title: 'Cadastrar restaurante' }} />
          <Stack.Screen name="restaurante/cardapio" options={{ title: 'Cardápio' }} />
          <Stack.Screen name="restaurante/item" options={{ title: 'Item do cardápio' }} />
        </Stack>
      </ThemeProvider>
    </SessaoProvider>
  );
}
