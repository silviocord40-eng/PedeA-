import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/**
 * Cartão de carimbos do programa de fidelidade: um carimbo por unidade comprada e o presente no fim,
 * preenchido quando o prêmio já foi ganho. Acima de 12 unidades, uma barra no lugar dos carimbos.
 */
export function ProgressoFidelidade({
  meta,
  progresso,
  ganhos,
  tamanho = 24,
}: {
  meta: number;
  progresso: number;
  ganhos: number;
  tamanho?: number;
}) {
  const tema = useTheme();
  // Com prêmio ganho e ainda não usado, o cartão aparece completo (todos os carimbos e o presente)
  // até o prêmio ser usado. As compras que já contam para o próximo aparecem no texto.
  const marcados = ganhos > 0 ? meta : progresso;
  const carimbo = { width: tamanho, height: tamanho, borderRadius: tamanho / 2 };
  if (meta > 12) {
    return (
      <View style={[estilos.barra, { backgroundColor: tema.success + '33' }]}>
        <View
          style={{
            width: `${(marcados / meta) * 100}%`,
            height: '100%',
            backgroundColor: tema.success,
            borderRadius: 5,
          }}
        />
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {Array.from({ length: meta }, (_, n) => {
        const marcado = n < marcados;
        return (
          <View
            key={n}
            style={[
              estilos.carimbo,
              carimbo,
              { borderColor: tema.success, backgroundColor: marcado ? tema.success : 'transparent' },
            ]}>
            {marcado ? <Ionicons name="checkmark" size={tamanho * 0.6} color="#ffffff" /> : null}
          </View>
        );
      })}
      <View
        style={[
          estilos.carimbo,
          carimbo,
          ganhos
            ? { borderColor: tema.success, backgroundColor: tema.success }
            : { borderColor: tema.success, borderStyle: 'dashed' },
        ]}>
        <Ionicons name="gift" size={tamanho * 0.55} color={ganhos ? '#ffffff' : tema.success} />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  carimbo: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  barra: { height: 10, borderRadius: 5, overflow: 'hidden' },
});
