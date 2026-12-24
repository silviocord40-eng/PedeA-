import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useColorScheme, View } from 'react-native';

// Fica atento desde o início ao aviso do navegador de que o atalho pode ser instalado.
import '@/lib/atalho';
import { AlertaPedidos } from '@/components/alerta-pedidos';
import { BotaoConfiguracoes } from '@/components/botao-configuracoes';
import { BotaoWhatsApp } from '@/components/botao-whatsapp';
import { NovaVersao } from '@/components/nova-versao';
import { CarrinhoProvider } from '@/lib/carrinho';
import { SessaoProvider } from '@/lib/sessao';
import { WhatsAppProvider } from '@/lib/whatsapp';

// O expo-router mostra esta tela no lugar de qualquer tela que quebrar.
export { TelaDeErro as ErrorBoundary } from '@/components/tela-de-erro';

export default function Layout() {
  const esquema = useColorScheme();
  return (
    <SessaoProvider>
      <CarrinhoProvider>
        <WhatsAppProvider>
          <ThemeProvider value={esquema === 'dark' ? DarkTheme : DefaultTheme}>
            <View style={{ flex: 1 }}>
              <Stack screenOptions={{ headerRight: () => <BotaoConfiguracoes /> }}>
                <Stack.Screen name="index" options={{ title: 'PedeAí' }} />
                <Stack.Screen name="entrar" options={{ title: 'Entrar' }} />
                <Stack.Screen name="restaurante/index" options={{ title: 'Meu restaurante' }} />
                <Stack.Screen name="restaurante/cadastro" options={{ title: 'Cadastrar restaurante' }} />
                <Stack.Screen name="restaurante/cardapio" options={{ title: 'Cardápio' }} />
                <Stack.Screen name="restaurante/item" options={{ title: 'Item do cardápio' }} />
                <Stack.Screen name="restaurante/fidelidade" options={{ title: 'Fidelidade' }} />
                <Stack.Screen name="fidelidade" options={{ title: 'Minha fidelidade' }} />
                <Stack.Screen name="restaurante/pedidos" options={{ title: 'Acompanhar pedidos' }} />
                <Stack.Screen name="restaurante/cancelados" options={{ title: 'Cancelados e excluídos' }} />
                <Stack.Screen name="restaurante/fazer-pedido" options={{ title: 'Fazer pedido' }} />
                <Stack.Screen name="restaurante/cozinha" options={{ title: 'Cozinha' }} />
                <Stack.Screen name="restaurante/entregas" options={{ title: 'Entregas' }} />
                <Stack.Screen name="restaurante/entregador-extrato" options={{ title: 'A receber do entregador' }} />
                <Stack.Screen name="restaurante/mesas" options={{ title: 'Mesas' }} />
                <Stack.Screen name="restaurante/lancar-pedido" options={{ title: 'Lançar pedido na mesa' }} />
                <Stack.Screen name="restaurante/venda-balcao" options={{ title: 'Venda no balcão' }} />
                <Stack.Screen name="restaurante/caixa" options={{ title: 'Caixa' }} />
                <Stack.Screen name="restaurante/loja" options={{ title: 'Minha loja' }} />
                <Stack.Screen name="restaurante/recebimento" options={{ title: 'Pagamentos' }} />
                <Stack.Screen name="restaurante/mercado-pago" options={{ title: 'Mercado Pago' }} />
                <Stack.Screen name="restaurante/funcionarios" options={{ title: 'Profissionais' }} />
                <Stack.Screen name="restaurante/acessos" options={{ title: 'Funções e acessos' }} />
                <Stack.Screen name="restaurante/clientes" options={{ title: 'Clientes' }} />
                <Stack.Screen name="restaurante/despesas" options={{ title: 'Despesas' }} />
                <Stack.Screen name="restaurante/fornecedores" options={{ title: 'Fornecedores' }} />
                <Stack.Screen name="restaurante/documentos" options={{ title: 'Documentação' }} />
                <Stack.Screen name="restaurante/documento" options={{ title: 'Documento' }} />
                <Stack.Screen name="restaurante/metricas" options={{ title: 'Relatórios financeiros' }} />
                <Stack.Screen name="restaurante/comissoes" options={{ title: 'Minhas comissões' }} />
                <Stack.Screen name="restaurante/avaliacoes" options={{ title: 'Avaliações dos clientes' }} />
                <Stack.Screen
                  name="loja/[id]"
                  options={{ title: 'Cardápio', headerRight: () => <BotaoConfiguracoes mostrarNome /> }}
                />
                <Stack.Screen
                  name="r/[slug]"
                  options={{ title: 'Cardápio', headerRight: () => <BotaoConfiguracoes mostrarNome /> }}
                />
                <Stack.Screen name="carrinho" options={{ title: 'Carrinho' }} />
                <Stack.Screen name="pedido/[id]" options={{ title: 'Acompanhar pedido' }} />
                <Stack.Screen name="pedidos" options={{ title: 'Meus pedidos' }} />
                <Stack.Screen name="mesa/[codigo]" options={{ title: 'Cardápio da mesa' }} />
                <Stack.Screen name="entregador" options={{ title: 'Entregas' }} />
                <Stack.Screen name="entregador-a-receber" options={{ title: 'A receber' }} />
                <Stack.Screen name="admin" options={{ title: 'Administração' }} />
                <Stack.Screen
                  name="configuracoes/index"
                  options={{ title: 'Configurações', headerRight: () => null }}
                />
                <Stack.Screen name="configuracoes/perfil" options={{ title: 'Meu perfil', headerRight: () => null }} />
                <Stack.Screen name="configuracoes/senha" options={{ title: 'Trocar senha', headerRight: () => null }} />
                <Stack.Screen
                  name="configuracoes/excluir-conta"
                  options={{ title: 'Excluir conta', headerRight: () => null }}
                />
              </Stack>
              <BotaoWhatsApp />
              <AlertaPedidos />
              <NovaVersao />
            </View>
          </ThemeProvider>
        </WhatsAppProvider>
      </CarrinhoProvider>
    </SessaoProvider>
  );
}
