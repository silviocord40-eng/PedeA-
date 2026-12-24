import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, CampoSenha, Cartao, Erro, Tela } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi } from '@/lib/api';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** O cliente apaga a própria conta. Com senha, confirma a senha; sem senha, a sessão já veio do código por SMS. */
export default function ExcluirConta() {
  const { token, usuario, sair } = useExigirLogin('cliente');
  const tema = useTheme();
  const [senha, setSenha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!token || !usuario) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }
  const pedeSenha = usuario.temSenha !== false;

  async function excluir() {
    setErro(null);
    setOcupado(true);
    try {
      await api('/auth/eu', { metodo: 'DELETE', token, corpo: pedeSenha ? { senha } : {} });
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
      await sair();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado. Tente de novo.');
      setOcupado(false);
    }
  }

  return (
    <Tela>
      <Cartao>
        <ThemedText type="smallBold" style={{ color: tema.danger }}>
          Isto não dá para desfazer
        </ThemedText>
        <ThemedText type="small">
          Seu nome, celular, CPF, endereços e senha são apagados, e você sai do PedeAí em todos os aparelhos. Seus
          brindes de fidelidade e a lista dos seus pedidos se perdem.
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Os restaurantes continuam com o valor e os itens dos pedidos que você fez, sem saber de quem foram.
        </ThemedText>
      </Cartao>
      {pedeSenha ? (
        <CampoSenha
          rotulo="Confirme com a sua senha"
          autoComplete="current-password"
          value={senha}
          onChangeText={setSenha}
        />
      ) : null}
      <Erro mensagem={erro} />
      <Botao titulo="Voltar" onPress={() => router.back()} />
      <Botao
        titulo="Excluir minha conta"
        variante="secundario"
        carregando={ocupado}
        desativado={pedeSenha && !senha}
        onPress={excluir}
      />
    </Tela>
  );
}
