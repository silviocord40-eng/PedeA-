import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { LogoPedeAi } from '@/components/logo';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, CampoSenha, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Usuario } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

type Modo = 'login' | 'cadastro' | 'esqueci';
const SENHA_MINIMA = 6;
const digitos = (t: string) => t.replace(/\D/g, '');

/** Entrar com celular e senha; cadastre-se e "esqueci minha senha" confirmam o celular por código SMS. */
export default function Entrar() {
  const { iniciar } = useSessao();
  const tema = useTheme();
  const [modo, setModo] = useState<Modo>('login');
  const [esperandoCodigo, setEsperandoCodigo] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [senha, setSenha] = useState('');
  const [codigo, setCodigo] = useState('');
  const [codigoDemo, setCodigoDemo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const celularOk = digitos(telefone).length === 11;
  const senhaOk = senha.length >= SENHA_MINIMA;

  function trocarModo(novo: Modo) {
    setModo(novo);
    setEsperandoCodigo(false);
    setCodigo('');
    setCodigoDemo(null);
    setSenha('');
    setErro(null);
    setAviso(null);
  }

  async function executar(fn: () => Promise<void>) {
    setErro(null);
    setAviso(null);
    setEnviando(true);
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setEnviando(false);
    }
  }

  async function concluir(r: { token: string; usuario: Usuario }) {
    await iniciar(r.token, r.usuario);
    router.replace('/');
  }

  const entrar = () =>
    executar(async () => {
      await concluir(await api('/auth/login', { metodo: 'POST', corpo: { telefone: digitos(telefone), senha } }));
    });

  const enviarCodigo = () =>
    executar(async () => {
      const r = await api<{ codigoDemo?: string }>('/auth/codigo', {
        metodo: 'POST',
        corpo: { telefone: digitos(telefone) },
      });
      setCodigoDemo(r.codigoDemo ?? null);
      setCodigo(r.codigoDemo ?? '');
      setEsperandoCodigo(true);
      setAviso(`Enviamos um código de 6 dígitos por SMS para ${telefone}.`);
    });

  const confirmarCodigo = () =>
    executar(async () => {
      const corpo = { telefone: digitos(telefone), senha, codigo, nome };
      await concluir(
        modo === 'cadastro'
          ? await api('/auth/cadastrar', { metodo: 'POST', corpo })
          : await api('/auth/redefinir-senha', { metodo: 'POST', corpo }),
      );
    });

  const link = (texto: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={{ alignSelf: 'center' }}>
      <ThemedText type="smallBold" style={{ color: tema.primary }}>
        {texto}
      </ThemedText>
    </Pressable>
  );

  const campoCelular = (
    <Campo
      rotulo="Celular com DDD"
      placeholder="(27) 99999-9999"
      keyboardType="phone-pad"
      autoComplete="tel"
      textContentType="telephoneNumber"
      value={telefone}
      editable={!esperandoCodigo}
      onChangeText={(t) => setTelefone(mascaraCelular(t))}
    />
  );

  // ---------- Código por SMS (cadastro e esqueci minha senha) ----------
  if (esperandoCodigo) {
    return (
      <Tela>
        <LogoPedeAi largura={180} />
        <ThemedText type="subtitle">Código de validação</ThemedText>
        {aviso ? <ThemedText themeColor="textSecondary">{aviso}</ThemedText> : null}
        {codigoDemo ? (
          <Cartao>
            <ThemedText type="smallBold">Modo demonstração</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Nesta versão de teste não enviamos SMS. Seu código é {codigoDemo} e já está preenchido.
            </ThemedText>
          </Cartao>
        ) : null}
        <Campo
          rotulo="Código recebido por SMS"
          placeholder="000000"
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          value={codigo}
          onChangeText={(t) => setCodigo(digitos(t))}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo={modo === 'cadastro' ? 'Confirmar e criar conta' : 'Confirmar e salvar senha'}
          onPress={confirmarCodigo}
          carregando={enviando}
          desativado={codigo.length !== 6}
        />
        <Botao titulo="Reenviar código" variante="secundario" desativado={enviando} onPress={enviarCodigo} />
        {link('Voltar', () => {
          setEsperandoCodigo(false);
          setErro(null);
        })}
      </Tela>
    );
  }

  // ---------- Cadastre-se ----------
  if (modo === 'cadastro') {
    return (
      <Tela>
        <LogoPedeAi largura={180} />
        <ThemedText type="subtitle">Crie sua conta</ThemedText>
        <ThemedText themeColor="textSecondary">Vamos confirmar seu celular com um código por SMS.</ThemedText>
        <Campo
          rotulo="Seu nome"
          placeholder="Como quer ser chamado"
          autoComplete="name"
          value={nome}
          onChangeText={setNome}
        />
        {campoCelular}
        <CampoSenha
          rotulo="Crie uma senha"
          placeholder={`Pelo menos ${SENHA_MINIMA} caracteres`}
          autoComplete="new-password"
          textContentType="newPassword"
          value={senha}
          onChangeText={setSenha}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo="Continuar"
          onPress={enviarCodigo}
          carregando={enviando}
          desativado={!nome.trim() || !celularOk || !senhaOk}
        />
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: Spacing.one }}>
          <ThemedText type="small" themeColor="textSecondary">
            Já tem cadastro?
          </ThemedText>
          {link('Entrar', () => trocarModo('login'))}
        </View>
      </Tela>
    );
  }

  // ---------- Esqueci minha senha ----------
  if (modo === 'esqueci') {
    return (
      <Tela>
        <LogoPedeAi largura={180} />
        <ThemedText type="subtitle">Esqueci minha senha</ThemedText>
        <ThemedText themeColor="textSecondary">
          Informe seu celular e a nova senha. Vamos mandar um código por SMS para confirmar.
        </ThemedText>
        {campoCelular}
        <CampoSenha
          rotulo="Nova senha"
          placeholder={`Pelo menos ${SENHA_MINIMA} caracteres`}
          autoComplete="new-password"
          textContentType="newPassword"
          value={senha}
          onChangeText={setSenha}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo="Enviar código"
          onPress={enviarCodigo}
          carregando={enviando}
          desativado={!celularOk || !senhaOk}
        />
        {link('Voltar para o login', () => trocarModo('login'))}
      </Tela>
    );
  }

  // ---------- Login ----------
  return (
    <Tela>
      <View style={{ paddingVertical: Spacing.three }}>
        <LogoPedeAi />
      </View>
      <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
        Delivery e pedidos na mesa dos restaurantes de Vila Velha.
      </ThemedText>
      {campoCelular}
      <CampoSenha
        rotulo="Senha"
        placeholder="Sua senha"
        autoComplete="current-password"
        textContentType="password"
        value={senha}
        onChangeText={setSenha}
        onSubmitEditing={() => celularOk && senha && entrar()}
      />
      <View style={{ alignItems: 'flex-end' }}>{link('Esqueci minha senha', () => trocarModo('esqueci'))}</View>
      <Erro mensagem={erro} />
      <Botao titulo="Entrar" onPress={entrar} carregando={enviando} desativado={!celularOk || !senha} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginTop: Spacing.two }}>
        <View style={{ flex: 1, height: 1, backgroundColor: tema.border }} />
        <ThemedText type="small" themeColor="textSecondary">
          Ainda não tem cadastro?
        </ThemedText>
        <View style={{ flex: 1, height: 1, backgroundColor: tema.border }} />
      </View>
      <Botao titulo="Cadastre-se" variante="secundario" onPress={() => trocarModo('cadastro')} />
    </Tela>
  );
}
