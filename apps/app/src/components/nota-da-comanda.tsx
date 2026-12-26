import { type ReactNode, useState } from 'react';
import { Linking, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type NotaFiscal } from '@/lib/api';
import { mascaraCpf } from '@/lib/formatar';

const VAZIO = { cpf: '', logradouro: '', numero: '', bairro: '', cidade: '', uf: '', cep: '' };

/** No caixa: a nota fiscal da comanda, com o link para imprimir ou o que falta para ela sair. */
export function NotaDaComanda({
  nota,
  entrega,
  token,
  aoMudar,
}: {
  nota: NotaFiscal;
  /** Na entrega, a nota leva o CPF e o endereço do cliente: o caixa pode completar. */
  entrega: boolean;
  token: string | null | undefined;
  aoMudar: () => void;
}) {
  const tema = useTheme();
  const [dados, setDados] = useState(VAZIO);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const mudar = (campo: keyof typeof VAZIO) => (v: string) => setDados({ ...dados, [campo]: v });

  async function tentarDeNovo() {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/fiscal/notas/${nota.id}/corrigir`, {
        metodo: 'POST',
        token,
        corpo: Object.fromEntries(Object.entries(dados).filter(([, v]) => v.trim())),
      });
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  const titulo = {
    pendente: 'Nota fiscal: emitindo…',
    autorizada: `Nota fiscal ${nota.numero ?? ''} emitida`.replace('  ', ' '),
    rejeitada: 'Nota fiscal não saiu',
    cancelada: 'Nota fiscal cancelada',
  }[nota.situacao];
  const ruim = nota.situacao === 'rejeitada' || nota.naoCancelou;
  return (
    <View style={{ gap: Spacing.two, borderTopWidth: 1, borderColor: tema.border, paddingTop: Spacing.two }}>
      <ThemedText
        type="smallBold"
        style={{ color: ruim ? tema.danger : nota.situacao === 'autorizada' ? tema.success : tema.text }}>
        {nota.naoCancelou ? 'Nota fiscal não foi cancelada' : titulo}
        {nota.teste ? ' · teste, sem valor fiscal' : ''}
      </ThemedText>
      {nota.mensagem ? <ThemedText type="small">{nota.mensagem}</ThemedText> : null}
      {nota.comandas.length > 1 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Uma nota só para as comandas {nota.comandas.join(', ')}.
        </ThemedText>
      ) : null}
      {nota.situacao === 'autorizada' && nota.url ? (
        <Botao titulo="Ver e imprimir a nota" variante="secundario" onPress={() => void Linking.openURL(nota.url!)} />
      ) : null}
      {nota.situacao === 'rejeitada' ? (
        <>
          {entrega ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Preencha só o que falta ou está errado:
              </ThemedText>
              <Campo rotulo="Rua" value={dados.logradouro} onChangeText={mudar('logradouro')} />
              <Par>
                <Campo rotulo="Número" value={dados.numero} onChangeText={mudar('numero')} />
                <Campo rotulo="Bairro" value={dados.bairro} onChangeText={mudar('bairro')} />
              </Par>
              <Par>
                <Campo rotulo="Cidade" value={dados.cidade} onChangeText={mudar('cidade')} />
                <Campo
                  rotulo="Estado"
                  placeholder="ES"
                  autoCapitalize="characters"
                  maxLength={2}
                  value={dados.uf}
                  onChangeText={mudar('uf')}
                />
              </Par>
            </>
          ) : null}
          <Par>
            <Campo
              rotulo="CPF do cliente"
              keyboardType="number-pad"
              value={dados.cpf}
              onChangeText={(v) => mudar('cpf')(mascaraCpf(v))}
            />
            {entrega ? (
              <Campo rotulo="CEP" keyboardType="number-pad" value={dados.cep} onChangeText={mudar('cep')} />
            ) : null}
          </Par>
          <Erro mensagem={erro} />
          <Botao titulo="Tentar emitir de novo" carregando={ocupado} onPress={() => void tentarDeNovo()} />
        </>
      ) : null}
    </View>
  );
}

/** Dois campos lado a lado. */
function Par({ children }: { children: ReactNode }) {
  const filhos = Array.isArray(children) ? children.filter(Boolean) : [children];
  return (
    <View style={{ flexDirection: 'row', gap: Spacing.two }}>
      {filhos.map((f, n) => (
        <View key={n} style={{ flex: 1 }}>
          {f}
        </View>
      ))}
    </View>
  );
}
