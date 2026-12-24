import { useState } from 'react';
import { View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const MINIMO = 3;

/** Confirmação de recusar, cancelar ou excluir um pedido: pergunta o motivo, que fica guardado para o dono. */
export function PedirMotivo({
  pergunta,
  sugestoes,
  confirmar,
  ocupado,
  aoConfirmar,
  aoVoltar,
}: {
  pergunta: string;
  /** Motivos mais comuns, para escolher com um toque. */
  sugestoes: string[];
  confirmar: string;
  ocupado: boolean;
  aoConfirmar: (motivo: string) => void;
  aoVoltar: () => void;
}) {
  const tema = useTheme();
  const [motivo, setMotivo] = useState('');
  const texto = motivo.trim();
  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" style={{ color: tema.danger }}>
        {pergunta}
      </ThemedText>
      <Pilulas
        opcoes={sugestoes.map((s) => ({ valor: s, rotulo: s }))}
        valor={motivo}
        aoEscolher={setMotivo}
        desativado={ocupado}
      />
      <Campo
        rotulo="Motivo"
        placeholder="Escolha acima ou escreva"
        value={motivo}
        onChangeText={setMotivo}
        maxLength={300}
        dica="Só o restaurante vê."
      />
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Botao titulo="Voltar" variante="secundario" desativado={ocupado} onPress={aoVoltar} />
        </View>
        <View style={{ flex: 1 }}>
          <Botao
            titulo={confirmar}
            carregando={ocupado}
            desativado={texto.length < MINIMO}
            onPress={() => aoConfirmar(texto)}
          />
        </View>
      </View>
    </View>
  );
}
