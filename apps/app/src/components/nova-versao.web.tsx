import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useCarrinho } from '@/lib/carrinho';
import { useSessao } from '@/lib/sessao';

const INTERVALO_MS = 5 * 60 * 1000;
/** O arquivo principal do app muda de nome a cada publicação. Em desenvolvimento não é assim, e nada é conferido. */
const ARQUIVO = /\/_expo\/static\/js\/web\/entry-[\w-]+\.js/;

/** Arquivo principal desta aba, guardado ao abrir. */
const daAba =
  typeof document === 'undefined'
    ? null
    : ([...document.scripts].map((s) => s.src.match(ARQUIVO)?.[0]).find(Boolean) ?? null);

async function saiuVersaoNova(): Promise<boolean> {
  if (!daAba) return false;
  try {
    const resposta = await fetch('/', { cache: 'no-store' });
    const publicado = resposta.ok ? (await resposta.text()).match(ARQUIVO)?.[0] : undefined;
    return !!publicado && publicado !== daAba;
  } catch {
    return false; // sem internet, ou no meio da publicação: confere na próxima
  }
}

/**
 * Aba que ficou aberta enquanto saía uma versão nova do PedeAí. Quando a pessoa volta para a aba e não está no meio
 * de nada (não digitou nesta tela e o carrinho está vazio), a página recarrega sozinha. Senão, aparece um aviso para
 * ela atualizar quando quiser. No restaurante é sempre o aviso: ao recarregar, o navegador só volta a tocar o som de
 * pedido novo depois de um toque na tela, e a loja poderia perder um pedido sem notar.
 */
export function NovaVersao() {
  const [nova, setNova] = useState(false);
  const { usuario } = useSessao();
  const { quantidadeTotal } = useCarrinho();
  const caminho = usePathname();
  const digitou = useRef(false);
  const daLoja = usuario?.papel === 'restaurante' || usuario?.papel === 'funcionario';
  const podeRecarregar = useRef(false);

  useEffect(() => {
    digitou.current = false;
  }, [caminho]);
  useEffect(() => {
    podeRecarregar.current = !daLoja && quantidadeTotal === 0;
  }, [daLoja, quantidadeTotal]);

  useEffect(() => {
    if (!daAba) return;
    const anotar = () => {
      digitou.current = true;
    };
    const conferir = async (voltou: boolean) => {
      if (!(await saiuVersaoNova())) return;
      if (voltou && podeRecarregar.current && !digitou.current) window.location.reload();
      else setNova(true);
    };
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void conferir(true);
    };
    const relogio = setInterval(() => void conferir(false), INTERVALO_MS);
    document.addEventListener('visibilitychange', aoVoltar);
    document.addEventListener('input', anotar, true);
    return () => {
      clearInterval(relogio);
      document.removeEventListener('visibilitychange', aoVoltar);
      document.removeEventListener('input', anotar, true);
    };
  }, []);

  if (!nova) return null;
  return (
    <View pointerEvents="box-none" style={estilos.camada}>
      <View style={estilos.aviso} accessibilityLiveRegion="polite">
        <ThemedText type="small" style={[estilos.texto, { flex: 1 }]}>
          Saiu uma versão nova do PedeAí.
        </ThemedText>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => window.location.reload()}>
          <ThemedText type="smallBold" style={[estilos.texto, { textDecorationLine: 'underline' }]}>
            Atualizar
          </ThemedText>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Fechar aviso" hitSlop={10} onPress={() => setNova(false)}>
          <ThemedText style={estilos.texto}>✕</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  camada: { position: 'absolute', top: 72, left: 0, right: 0, alignItems: 'center', paddingHorizontal: Spacing.three },
  aviso: {
    width: '100%',
    maxWidth: 480,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: 14,
    backgroundColor: '#1F2937',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)',
  },
  texto: { color: '#fff' },
});
