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
 * Identificação do cliente no carrinho: digita o celular e pronto. Quem já pediu antes vê o nome e o
 * endereço salvos (com parte escondida, por segurança); quem é novo informa o nome completo e o cadastro
 * fica salvo na hora. Contas com senha, da equipe ou de entregador continuam confirmando por código.
 */
export function EntrarPeloCelular({
  novoCliente = false,
  pedeEndereco = true,
}: {
  /** Veio do "Não é você?": abre direto o cadastro de cliente novo (nome, celular e endereço). */
  novoCliente?: boolean;
  /** Na retirada o endereço não é pedido. */
  pedeEndereco?: boolean;
} = {}) {
  const tema = useTheme();
  const { iniciar } = useSessao();
  const [telefone, setTelefone] = useState('');
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [etapa, setEtapa] = useState<'celular' | 'nome' | 'codigo' | 'novo'>(novoCliente ? 'novo' : 'celular');
  const [endereco, setEndereco] = useState('');
  const [complemento, setComplemento] = useState('');
  const [codigoDemo, setCodigoDemo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function executar(fn: () => Promise<void>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  async function enviarCodigo() {
    const r = await api<{ codigoDemo?: string }>('/auth/codigo', {
      metodo: 'POST',
      corpo: { telefone: digitos(telefone) },
    });
    setCodigoDemo(r.codigoDemo ?? null);
    setCodigo(r.codigoDemo ?? '');
    setEtapa('codigo');
  }

  /** Só o celular (e o nome, no primeiro acesso). */
  const continuar = () =>
    executar(async () => {
      try {
        const r = await api<{ token: string; usuario: Usuario }>('/auth/telefone', {
          metodo: 'POST',
          corpo: { telefone: digitos(telefone), ...(etapa === 'nome' ? { nome: nome.trim() } : {}) },
        });
        await iniciar(r.token, r.usuario);
      } catch (e) {
        if (e instanceof ErroApi && e.message.includes('informe seu nome')) {
          setEtapa('nome');
          return;
        }
        // Conta protegida: confirma pelo código por SMS.
        if (e instanceof ErroApi && e.status === 409) {
          await enviarCodigo();
          return;
        }
        throw e;
      }
    });

  /**
   * Cliente novo depois do "Não é você?": cria a conta com nome e celular e já salva o endereço.
   * Celular que já é de outro cliente é recusado pela API; a pessoa informa o próprio celular.
   */
  const cadastrarNovo = () =>
    executar(async () => {
      const r = await api<{ token: string; usuario: Usuario }>('/auth/telefone', {
        metodo: 'POST',
        corpo: { telefone: digitos(telefone), nome: nome.trim(), novo: true },
      });
      let usuario = r.usuario;
      if (pedeEndereco && endereco.trim()) {
        usuario = await api<Usuario>('/auth/eu', {
          metodo: 'PATCH',
          token: r.token,
          corpo: { endereco: endereco.trim(), complemento: complemento.trim() || null },
        });
      }
      await iniciar(r.token, usuario);
    });

  const novoOk =
    nome.trim().length >= 3 && digitos(telefone).length === 11 && (!pedeEndereco || endereco.trim().length >= 5);

  if (etapa === 'novo') {
    return (
      <View style={{ gap: Spacing.two }}>
        <ThemedText type="small" themeColor="textSecondary">
          Novo por aqui? Preencha seus dados para fazer o pedido. Use o seu próprio celular: cada celular é de um
          cliente só.
        </ThemedText>
        <Campo
          rotulo="Nome completo"
          placeholder="Ex.: Maria da Silva"
          autoComplete="name"
          autoCapitalize="words"
          value={nome}
          onChangeText={setNome}
        />
        <Campo
          rotulo="Celular"
          placeholder="(27) 99999-0000"
          keyboardType="phone-pad"
          autoComplete="tel"
          value={telefone}
          onChangeText={(t) => setTelefone(mascaraCelular(t))}
        />
        {pedeEndereco ? (
          <>
            <Campo
              rotulo="Endereço da sua casa"
              placeholder="Rua, número e bairro"
              autoComplete="street-address"
              value={endereco}
              onChangeText={setEndereco}
              dica="Depois você confere o ponto no mapa."
            />
            <Campo
              rotulo="Complemento (opcional)"
              placeholder="Apto, bloco, ponto de referência"
              value={complemento}
              onChangeText={setComplemento}
            />
          </>
        ) : null}
        <Erro mensagem={erro} />
        <Botao titulo="Cadastrar e continuar" onPress={cadastrarNovo} carregando={ocupado} desativado={!novoOk} />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setEtapa('celular');
            setErro(null);
          }}>
          <ThemedText type="small" style={{ color: tema.primary }}>
            Já tenho cadastro
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  const confirmarCodigo = () =>
    executar(async () => {
      const r = await api<{ token: string; usuario: Usuario }>('/auth/entrar', {
        metodo: 'POST',
        corpo: { telefone: digitos(telefone), codigo },
      });
      await iniciar(r.token, r.usuario);
    });

  return (
    <View style={{ gap: Spacing.two }}>
      <ThemedText type="small" themeColor="textSecondary">
        Digite seu celular. Se você já pediu antes, seus dados aparecem na hora.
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
          onPress={continuar}
          carregando={ocupado}
          desativado={digitos(telefone).length !== 11}
        />
      ) : null}
      {etapa === 'nome' ? (
        <>
          <Campo
            rotulo="Nome completo"
            placeholder="Ex.: Maria da Silva"
            autoComplete="name"
            autoCapitalize="words"
            value={nome}
            onChangeText={setNome}
            dica="Primeiro pedido? Bem-vindo! Informe seu nome completo. Seus dados ficam salvos para a próxima vez."
          />
          <Botao titulo="Confirmar" onPress={continuar} carregando={ocupado} desativado={nome.trim().length < 3} />
        </>
      ) : null}
      {etapa === 'codigo' ? (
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
                : `Este celular tem uma conta protegida. Enviamos um código por SMS para ${telefone}.`
            }
          />
          <Botao titulo="Confirmar" onPress={confirmarCodigo} carregando={ocupado} desativado={codigo.length !== 6} />
        </>
      ) : null}
      {etapa !== 'celular' ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setEtapa('celular');
            setCodigo('');
            setErro(null);
          }}>
          <ThemedText type="small" style={{ color: tema.primary }}>
            Trocar o celular
          </ThemedText>
        </Pressable>
      ) : null}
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
