import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Pedido } from '@/lib/api';

const NOTAS = Array.from({ length: 11 }, (_, n) => ({ valor: String(n), rotulo: String(n) }));

/** Pedido que já chegou ao cliente e pode receber (ou já recebeu) a avaliação. */
export const podeAvaliar = (p: Pedido) => p.status === 'entregue' && !p.mascarado;

/**
 * Avaliação do pedido pelo cliente: nota de 0 a 10 e um campo de observações.
 * Aparece depois que o pedido chega; depois de enviada, mostra a nota dada.
 */
export function AvaliarPedido({
  pedido,
  token,
  aoAvaliar,
}: {
  pedido: Pedido;
  token: string | null;
  aoAvaliar: (p: Pedido) => void;
}) {
  const tema = useTheme();
  const [nota, setNota] = useState<string | null>(null);
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (!podeAvaliar(pedido)) return null;

  if (pedido.avaliacaoNota !== null && pedido.avaliacaoNota !== undefined) {
    return (
      <Cartao>
        <ThemedText type="smallBold">Sua avaliação</ThemedText>
        <ThemedText type="subtitle" style={{ color: tema.primary }}>
          {pedido.avaliacaoNota} / 10
        </ThemedText>
        {pedido.avaliacaoObservacao ? (
          <ThemedText type="small" themeColor="textSecondary">
            “{pedido.avaliacaoObservacao}”
          </ThemedText>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">
          Obrigado! A loja recebeu sua avaliação.
        </ThemedText>
      </Cartao>
    );
  }

  async function enviar() {
    if (nota === null) {
      setErro('Escolha uma nota de 0 a 10.');
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const atualizado = await api<Pedido>(`/pedidos/${pedido.id}/avaliacao`, {
        metodo: 'POST',
        token,
        corpo: { nota: Number(nota), observacao: observacao.trim() || undefined },
      });
      aoAvaliar(atualizado);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Avalie seu pedido</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        De 0 a 10, que nota você dá para este pedido?
      </ThemedText>
      <View style={{ gap: Spacing.one }}>
        <Pilulas opcoes={NOTAS} valor={nota} aoEscolher={setNota} desativado={enviando} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <ThemedText type="small" themeColor="textSecondary">
            0 = muito ruim
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            10 = excelente
          </ThemedText>
        </View>
      </View>
      <Campo
        rotulo="Observações (opcional)"
        placeholder="Conte o que achou do pedido"
        multiline
        maxLength={500}
        value={observacao}
        onChangeText={setObservacao}
      />
      <Erro mensagem={erro} />
      <Botao titulo="Enviar avaliação" carregando={enviando} onPress={enviar} />
    </Cartao>
  );
}
