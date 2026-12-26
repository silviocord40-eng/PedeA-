import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';

import { CamposFiscais, type Codigos, codigosParaEnviar, SEM_CODIGOS, textosDosCodigos } from '@/components/campos-fiscais';
import { ThemedText } from '@/components/themed-text';
import { Botao, CampoSenha, Cartao, Erro, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Fiscal } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

const SITE_FOCUS = 'https://focusnfe.com.br/precos/';

/**
 * Nota fiscal, na tela Minha loja (só o dono): sem fiscal (padrão) ou com fiscal. Com fiscal, o dono contrata a
 * Focus NFe por conta própria e cola aqui a chave de acesso dela.
 */
export function FiscalDaLoja() {
  const { token } = useSessao();
  const tema = useTheme();
  const [dados, setDados] = useState<Fiscal | null>(null);
  /** Escolheu "Com fiscal", mas ainda falta preencher e salvar. */
  const [preparando, setPreparando] = useState(false);
  const [chave, setChave] = useState('');
  const [codigos, setCodigos] = useState<Codigos>(SEM_CODIGOS);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [salvo, setSalvo] = useState(false);

  const chamar = useCallback(
    async (metodo: 'GET' | 'PATCH', corpo?: object) => {
      setErro(null);
      setOcupado(true);
      try {
        const r = await api<Fiscal>('/restaurantes/meu/fiscal', { metodo, token, corpo });
        setDados(r);
        setCodigos(textosDosCodigos(r.padrao));
        return true;
      } catch (e) {
        setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
        return false;
      } finally {
        setOcupado(false);
      }
    },
    [token],
  );

  useFocusEffect(
    useCallback(() => {
      if (token) void chamar('GET');
    }, [token, chamar]),
  );

  if (!dados) {
    return (
      <Cartao>
        <ThemedText type="smallBold">Nota fiscal</ThemedText>
        {erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}
      </Cartao>
    );
  }

  const comFiscal = dados.ativo || preparando;

  async function escolher(v: 'sem' | 'com') {
    if (v === 'com') return setPreparando(true);
    setPreparando(false);
    if (dados?.ativo) await chamar('PATCH', { ativo: false });
  }

  async function salvar() {
    setSalvo(false);
    const ok = await chamar('PATCH', {
      ativo: true,
      ...(chave.trim() ? { chave: chave.trim() } : {}),
      padrao: codigosParaEnviar(codigos),
    });
    if (!ok) return;
    setChave('');
    setPreparando(false);
    setSalvo(true);
    setTimeout(() => setSalvo(false), 2500);
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Nota fiscal</ThemedText>
      <Pilulas
        opcoes={[
          { valor: 'sem' as const, rotulo: 'Sem fiscal' },
          { valor: 'com' as const, rotulo: 'Com fiscal' },
        ]}
        valor={comFiscal ? 'com' : 'sem'}
        desativado={ocupado}
        aoEscolher={(v) => void escolher(v)}
      />
      {!comFiscal ? (
        <ThemedText type="small" themeColor="textSecondary">
          O PedeAí não emite nota. A comanda impressa não vale como nota fiscal: se a sua loja for obrigada a emitir, ela
          continua responsável por fazer isso por fora.
        </ThemedText>
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            A nota do consumidor (NFC-e) sai sozinha quando a venda é paga. O serviço é da Focus NFe: você contrata e paga
            direto a ela, separado do PedeAí. Por enquanto, só para lojas do Simples Nacional ou MEI.
          </ThemedText>
          {dados.teste ? (
            <View style={{ borderWidth: 1, borderColor: tema.danger, borderRadius: 12, padding: Spacing.two }}>
              <ThemedText type="smallBold" style={{ color: tema.danger }}>
                Em teste: as notas não têm valor fiscal
              </ThemedText>
              <ThemedText type="small">
                Use a chave de homologação da Focus NFe. Enquanto isso, continue emitindo suas notas como já faz.
              </ThemedText>
            </View>
          ) : null}
          {dados.ativo && !dados.chaveRecusada && !dados.trocarChave ? (
            <ThemedText type="small" style={{ color: tema.success }}>
              ✓ Ligada à Focus NFe
            </ThemedText>
          ) : null}
          {dados.chaveRecusada ? (
            <Erro mensagem="A Focus NFe recusou a chave de acesso. Cole uma chave nova: as notas que ficaram esperando saem em seguida." />
          ) : null}
          {dados.trocarChave ? (
            <Erro mensagem="A chave salva é de teste. Cole a chave de produção da Focus NFe para emitir notas de verdade." />
          ) : null}
          {dados.paraCorrigir ? (
            <ThemedText type="small" style={{ color: tema.danger }}>
              {dados.paraCorrigir === 1 ? '1 nota precisa' : `${dados.paraCorrigir} notas precisam`} de atenção. Veja em
              Caixa, nas comandas fechadas.
            </ThemedText>
          ) : null}

          <ThemedText type="smallBold">1. Contrate a Focus NFe</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Cadastre lá a sua empresa e o certificado digital A1. O contador ajuda com a inscrição estadual, o
            credenciamento na Sefaz e o código CSC.
          </ThemedText>
          <Botao titulo="Ver planos da Focus NFe" variante="secundario" onPress={() => void Linking.openURL(SITE_FOCUS)} />

          <ThemedText type="smallBold">2. Cole a chave de acesso</ThemedText>
          <CampoSenha
            rotulo={dados.temChave ? 'Trocar a chave (opcional)' : 'Chave de acesso (token)'}
            placeholder={dados.temChave ? 'Chave salva' : undefined}
            value={chave}
            onChangeText={setChave}
            dica="Fica no painel da Focus NFe, no cadastro da sua empresa. O PedeAí guarda a chave protegida e não a mostra de novo."
          />

          <ThemedText type="smallBold">3. Códigos de imposto dos produtos</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Peça ao contador. Estes valem para todos os produtos; os que forem diferentes, como bebidas, você preenche no
            próprio produto, em Cardápio.
          </ThemedText>
          <CamposFiscais valor={codigos} aoMudar={setCodigos} />
          <Erro mensagem={erro} />
          <Botao
            titulo={salvo ? 'Salvo!' : dados.ativo ? 'Salvar nota fiscal' : 'Ligar nota fiscal'}
            carregando={ocupado}
            onPress={() => void salvar()}
          />
        </>
      )}
      {!comFiscal ? <Erro mensagem={erro} /> : null}
    </Cartao>
  );
}
