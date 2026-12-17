import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Tela com rolagem, largura máxima na web e teclado que não cobre os campos. */
export function Tela({ children, rodape }: { children: ReactNode; rodape?: ReactNode }) {
  const tema = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: tema.background }} edges={['bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={estilos.rolagem} keyboardShouldPersistTaps="handled">
          <View style={estilos.conteudo}>{children}</View>
        </ScrollView>
        {rodape ? (
          <View style={[estilos.rodape, { borderTopColor: tema.border, backgroundColor: tema.background }]}>
            <View style={estilos.conteudo}>{rodape}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Campo({ rotulo, dica, ...props }: TextInputProps & { rotulo: string; dica?: string }) {
  const tema = useTheme();
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="smallBold">{rotulo}</ThemedText>
      <TextInput
        placeholderTextColor={tema.textSecondary}
        style={[estilos.campo, { color: tema.text, borderColor: tema.border, backgroundColor: tema.backgroundElement }]}
        {...props}
      />
      {dica ? (
        <ThemedText type="small" themeColor="textSecondary">
          {dica}
        </ThemedText>
      ) : null}
    </View>
  );
}

/** Campo de senha com o "olho" para mostrar ou esconder o que foi digitado. */
export function CampoSenha({ rotulo, dica, ...props }: TextInputProps & { rotulo: string; dica?: string }) {
  const tema = useTheme();
  const [visivel, setVisivel] = useState(false);
  return (
    <View style={{ gap: Spacing.one }}>
      <ThemedText type="smallBold">{rotulo}</ThemedText>
      <View
        style={[
          estilos.campo,
          estilos.campoSenha,
          { borderColor: tema.border, backgroundColor: tema.backgroundElement },
        ]}>
        <TextInput
          placeholderTextColor={tema.textSecondary}
          secureTextEntry={!visivel}
          autoCapitalize="none"
          autoCorrect={false}
          style={[estilos.entradaSenha, { color: tema.text }]}
          accessibilityLabel={rotulo}
          {...props}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visivel ? 'Esconder senha' : 'Mostrar senha'}
          onPress={() => setVisivel((v) => !v)}
          hitSlop={10}
          style={estilos.olho}>
          <Image
            source={visivel ? require('@/assets/images/olho-fechado.png') : require('@/assets/images/olho-aberto.png')}
            style={{ width: 24, height: 24, tintColor: tema.textSecondary }}
          />
        </Pressable>
      </View>
      {dica ? (
        <ThemedText type="small" themeColor="textSecondary">
          {dica}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function Botao({
  titulo,
  onPress,
  carregando = false,
  desativado = false,
  variante = 'primario',
}: {
  titulo: string;
  onPress: () => void;
  carregando?: boolean;
  desativado?: boolean;
  variante?: 'primario' | 'secundario';
}) {
  const tema = useTheme();
  const primario = variante === 'primario';
  const inativo = desativado || carregando;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={inativo}
      style={({ pressed }) => [
        estilos.botao,
        primario
          ? { backgroundColor: tema.primary }
          : { borderWidth: 1, borderColor: tema.border, backgroundColor: 'transparent' },
        { opacity: inativo ? 0.5 : pressed ? 0.8 : 1 },
      ]}>
      {carregando ? (
        <ActivityIndicator color={primario ? tema.onPrimary : tema.text} />
      ) : (
        <ThemedText style={{ color: primario ? tema.onPrimary : tema.text, fontWeight: 700 }}>{titulo}</ThemedText>
      )}
    </Pressable>
  );
}

export function Erro({ mensagem }: { mensagem: string | null }) {
  const tema = useTheme();
  if (!mensagem) return null;
  return (
    <ThemedText type="small" style={{ color: tema.danger }} accessibilityLiveRegion="polite">
      {mensagem}
    </ThemedText>
  );
}

/** `destaque`: borda na cor principal, para chamar a atenção (ex.: a mesa que acabou de receber pedido). */
export function Cartao({ children, destaque = false }: { children: ReactNode; destaque?: boolean }) {
  const tema = useTheme();
  return (
    <View
      style={[
        estilos.cartao,
        { backgroundColor: tema.backgroundElement },
        destaque ? { borderWidth: 2, borderColor: tema.primary } : null,
      ]}>
      {children}
    </View>
  );
}

/** Lista de opções em "pílulas" (escolha única). */
export function Pilulas<T extends string>({
  opcoes,
  valor,
  aoEscolher,
  desativado = false,
}: {
  opcoes: { valor: T; rotulo: string }[];
  valor: T | null;
  aoEscolher: (v: T) => void;
  desativado?: boolean;
}) {
  const tema = useTheme();
  return (
    <View style={estilos.pilulas} accessibilityRole="radiogroup">
      {opcoes.map((o) => {
        const ativa = o.valor === valor;
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="radio"
            accessibilityState={{ checked: ativa, disabled: desativado }}
            disabled={desativado}
            onPress={() => aoEscolher(o.valor)}
            style={[
              estilos.pilula,
              {
                borderColor: ativa ? tema.primary : tema.border,
                backgroundColor: ativa ? tema.primary : 'transparent',
                opacity: desativado ? 0.6 : 1,
              },
            ]}>
            <ThemedText type="small" style={{ color: ativa ? tema.onPrimary : tema.text }}>
              {o.rotulo}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pílulas de escolha múltipla: cada uma liga e desliga sozinha. */
export function Marcadores<T extends string>({
  opcoes,
  marcados,
  aoTocar,
  desativado = false,
}: {
  opcoes: { valor: T; rotulo: string }[];
  marcados: readonly T[];
  aoTocar: (v: T) => void;
  desativado?: boolean;
}) {
  const tema = useTheme();
  return (
    <View style={estilos.pilulas}>
      {opcoes.map((o) => {
        const ativa = marcados.includes(o.valor);
        return (
          <Pressable
            key={o.valor}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: ativa, disabled: desativado }}
            disabled={desativado}
            onPress={() => aoTocar(o.valor)}
            style={[
              estilos.pilula,
              {
                borderColor: ativa ? tema.primary : tema.border,
                backgroundColor: ativa ? tema.primary : 'transparent',
                opacity: desativado ? 0.6 : 1,
              },
            ]}>
            <ThemedText type="small" style={{ color: ativa ? tema.onPrimary : tema.text }}>
              {o.rotulo}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const estilos = StyleSheet.create({
  pilulas: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  pilula: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  // Embaixo sobra espaço para o botão fixo do WhatsApp não cobrir o fim da tela.
  rolagem: { flexGrow: 1, alignItems: 'center', padding: Spacing.four, paddingBottom: 96 },
  conteudo: { width: '100%', maxWidth: Math.min(MaxContentWidth, 480), gap: Spacing.three },
  rodape: { alignItems: 'center', paddingHorizontal: Spacing.four, paddingVertical: Spacing.three, borderTopWidth: 1 },
  campo: { borderWidth: 1, borderRadius: 12, paddingHorizontal: Spacing.three, paddingVertical: 12, fontSize: 16 },
  campoSenha: { flexDirection: 'row', alignItems: 'center', paddingVertical: 0, paddingRight: Spacing.two },
  entradaSenha: { flex: 1, fontSize: 16, paddingVertical: 12, outlineStyle: 'none' } as object,
  olho: { padding: Spacing.two },
  botao: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', minHeight: 50 },
  cartao: { borderRadius: 16, padding: Spacing.three, gap: Spacing.two },
});
