import { router } from 'expo-router';
import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { api, ErroApi, type Usuario } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

type Etapa = 'telefone' | 'codigo';

export default function Entrar() {
  const { iniciar } = useSessao();
  const [etapa, setEtapa] = useState<Etapa>('telefone');
  const [telefone, setTelefone] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [pedirNome, setPedirNome] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [codigoDemo, setCodigoDemo] = useState<string | null>(null);

  async function enviarCodigo() {
    setErro(null);
    setEnviando(true);
    try {
      const r = await api<{ codigoDemo?: string }>('/auth/codigo', { metodo: 'POST', corpo: { telefone } });
      setCodigoDemo(r.codigoDemo ?? null);
      if (r.codigoDemo) setCodigo(r.codigoDemo);
      setEtapa('codigo');
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  async function confirmar() {
    setErro(null);
    setEnviando(true);
    try {
      const { token, usuario } = await api<{ token: string; usuario: Usuario }>('/auth/entrar', {
        metodo: 'POST',
        corpo: { telefone, codigo, nome: nome || undefined },
      });
      await iniciar(token, usuario);
      router.replace('/');
    } catch (e) {
      // No primeiro acesso a API pede o nome antes de criar a conta.
      if (e instanceof ErroApi && e.status === 400 && e.message.includes('nome')) {
        setPedirNome(true);
        setErro('É seu primeiro acesso: informe seu nome para criar a conta.');
      } else {
        setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      }
    } finally {
      setEnviando(false);
    }
  }

  if (etapa === 'telefone') {
    return (
      <Tela>
        <ThemedText type="subtitle">Qual é o seu celular?</ThemedText>
        <ThemedText themeColor="textSecondary">Vamos mandar um código por SMS. Não precisa de senha.</ThemedText>
        <Campo
          rotulo="Celular com DDD"
          placeholder="(27) 99999-9999"
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          value={telefone}
          onChangeText={(t) => setTelefone(mascaraCelular(t))}
          onSubmitEditing={enviarCodigo}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo="Receber código"
          onPress={enviarCodigo}
          carregando={enviando}
          desativado={telefone.replace(/\D/g, '').length < 11}
        />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Digite o código</ThemedText>
      <ThemedText themeColor="textSecondary">Enviamos um código de 6 dígitos para {telefone}.</ThemedText>
      {codigoDemo ? (
        <Cartao>
          <ThemedText type="smallBold">Modo demonstração</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Nesta versão de teste não enviamos SMS. Seu código é {codigoDemo} e já está preenchido.
          </ThemedText>
        </Cartao>
      ) : null}
      <Campo
        rotulo="Código"
        placeholder="000000"
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        value={codigo}
        onChangeText={(t) => setCodigo(t.replace(/\D/g, ''))}
      />
      {pedirNome ? (
        <Campo rotulo="Seu nome" placeholder="Como quer ser chamado" autoComplete="name" value={nome} onChangeText={setNome} />
      ) : null}
      <Erro mensagem={erro} />
      <Botao
        titulo="Entrar"
        onPress={confirmar}
        carregando={enviando}
        desativado={codigo.length !== 6 || (pedirNome && !nome.trim())}
      />
      <Botao
        titulo="Trocar o número"
        variante="secundario"
        onPress={() => {
          setEtapa('telefone');
          setCodigo('');
          setErro(null);
        }}
      />
    </Tela>
  );
}
