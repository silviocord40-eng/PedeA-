import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, CampoSenha, Erro, Tela } from '@/components/ui';
import { api, ErroApi, type Usuario } from '@/lib/api';
import { useExigirLogin } from '@/lib/use-exigir-login';

const SENHA_MINIMA = 6;

/** Trocar senha (ou criar a primeira, em conta antiga que só entrava com o código por SMS). */
export default function TrocarSenha() {
  const { token, usuario, atualizarUsuario } = useExigirLogin('restaurante');
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetir, setRepetir] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!token || !usuario) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  const criando = usuario.temSenha === false;
  const novaOk = nova.length >= SENHA_MINIMA;
  const confere = nova === repetir;
  const pronto = (criando || atual.length > 0) && novaOk && confere;

  async function salvar() {
    setErro(null);
    setSalvando(true);
    try {
      await api<Usuario>('/auth/trocar-senha', {
        metodo: 'POST',
        token,
        corpo: { ...(criando ? {} : { senhaAtual: atual }), novaSenha: nova },
      });
      await atualizarUsuario();
      router.back();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Tela>
      {criando ? (
        <ThemedText themeColor="textSecondary">
          Sua conta ainda não tem senha. Crie uma para entrar com o celular e a senha, sem esperar o SMS.
        </ThemedText>
      ) : (
        <CampoSenha rotulo="Senha atual" autoComplete="current-password" value={atual} onChangeText={setAtual} />
      )}
      <CampoSenha
        rotulo="Nova senha"
        autoComplete="new-password"
        value={nova}
        onChangeText={setNova}
        dica={`Pelo menos ${SENHA_MINIMA} caracteres.`}
      />
      <CampoSenha
        rotulo="Repita a nova senha"
        autoComplete="new-password"
        value={repetir}
        onChangeText={setRepetir}
        dica={repetir && !confere ? 'As senhas não são iguais.' : undefined}
      />
      <Erro mensagem={erro} />
      <Botao
        titulo={criando ? 'Criar senha' : 'Trocar senha'}
        onPress={salvar}
        carregando={salvando}
        desativado={!pronto}
      />
    </Tela>
  );
}
