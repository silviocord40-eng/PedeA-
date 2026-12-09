import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Usuario } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

const digitos = (t: string) => t.replace(/\D/g, '');

/**
 * Identificação do cliente no carrinho: digita o celular, confirma o código e o app já traz o cadastro
 * (nome e endereço) de quem já pediu antes. Quem é novo informa o nome completo.
 */
export function EntrarPeloCelular() {
  const tema = useTheme();
  const { iniciar } = useSessao();
  const [telefone, setTelefone] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [etapa, setEtapa] = useState<'celular' | 'codigo'>('celular');
  const [novo, setNovo] = useState(false);
  const [codigoDemo, setCodigoDemo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function executar(fn: () => Promise<void>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof ErroApi && e.message.includes('informe seu nome')) {
        setNovo(true);
        setErro(null);
      } else setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  const enviarCodigo = () =>
    executar(async () => {
      const r = await api<{ codigoDemo?: string }>('/auth/codigo', {
        metodo: 'POST',
        corpo: { telefone: digitos(telefone) },
      });
      setCodigoDemo(r.codigoDemo ?? null);
      setCodigo(r.codigoDemo ?? '');
      setEtapa('codigo');
    });

  const confirmar = () =>
    executar(async () => {
      const r = await api<{ token: string; usuario: Usuario }>('/auth/entrar', {
        metodo: 'POST',
        corpo: { telefone: digitos(telefone), codigo, ...(novo ? { nome: nome.trim() } : {}) },
      });
      await iniciar(r.token, r.usuario);
    });

  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        Digite seu celular. Se você já pediu antes, seu nome e endereço aparecem preenchidos.
      </ThemedText>
      <Campo
        rotulo="Celular"
        placeholder="(27) 99999-0000"
        keyboardType="phone-pad"
        autoComplete="tel"
        value={telefone}
        editable={etapa === 'celular'}
        onChangeText={(t) => setTelefone(mascaraCelular(t))}
      />
      {etapa === 'celular' ? (
        <Botao
          titulo="Continuar"
          onPress={enviarCodigo}
          carregando={ocupado}
          desativado={digitos(telefone).length !== 11}
        />
      ) : (
        <>
          <Campo
            rotulo="Código de 6 dígitos"
            keyboardType="number-pad"
            autoComplete="sms-otp"
            maxLength={6}
            value={codigo}
            onChangeText={(t) => setCodigo(digitos(t))}
            dica={
              codigoDemo
                ? `Nesta versão de teste não enviamos SMS. Seu código é ${codigoDemo} e já está preenchido.`
                : `Enviamos o código por SMS para ${telefone}.`
            }
          />
          {novo ? (
            <Campo
              rotulo="Nome completo"
              placeholder="Ex.: Maria da Silva"
              autoComplete="name"
              autoCapitalize="words"
              value={nome}
              onChangeText={setNome}
              dica="Primeiro pedido? Bem-vindo! Informe seu nome completo."
            />
          ) : null}
          <Botao
            titulo="Confirmar"
            onPress={confirmar}
            carregando={ocupado}
            desativado={codigo.length !== 6 || (novo && nome.trim().length < 3)}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setEtapa('celular');
              setNovo(false);
              setCodigo('');
            }}>
            <ThemedText type="small" style={{ color: tema.primary }}>
              Trocar o celular
            </ThemedText>
          </Pressable>
        </>
      )}
      <Erro mensagem={erro} />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/entrar', params: { perfil: 'cliente' } })}>
        <ThemedText type="small" style={{ color: tema.primary }}>
          Prefiro entrar com senha
        </ThemedText>
      </Pressable>
    </View>
  );
}
