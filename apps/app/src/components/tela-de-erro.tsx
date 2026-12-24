import type { ErrorBoundaryProps } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

/**
 * Aparece no lugar da tela em branco quando algo quebra. Não usa os componentes do app nem a sessão, porque o erro
 * pode ter vindo deles.
 */
export function TelaDeErro({ error, retry }: ErrorBoundaryProps) {
  console.error(error);
  return (
    <View style={estilos.tela}>
      <Text style={estilos.titulo}>Algo deu errado nesta tela</Text>
      <Text style={estilos.texto}>
        Seus pedidos e cadastros estão guardados. Tente de novo; se continuar, feche o PedeAí e abra outra vez.
      </Text>
      <Pressable
        accessibilityRole="button"
        style={estilos.botao}
        onPress={() => {
          // Na web, recarregar também busca a versão mais nova do app.
          if (Platform.OS === 'web') window.location.reload();
          else void retry();
        }}>
        <Text style={estilos.botaoTexto}>Tentar de novo</Text>
      </Pressable>
    </View>
  );
}

const estilos = StyleSheet.create({
  tela: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: '#ffffff' },
  titulo: { fontSize: 22, fontWeight: 700, color: '#111827', textAlign: 'center' },
  texto: { fontSize: 16, lineHeight: 24, color: '#4B5563', textAlign: 'center', maxWidth: 420 },
  botao: { backgroundColor: '#EA580C', borderRadius: 12, paddingVertical: 14, paddingHorizontal: 32 },
  botaoTexto: { color: '#ffffff', fontSize: 16, fontWeight: 700 },
});
