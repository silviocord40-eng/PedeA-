import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { CampoEndereco, type EnderecoEscolhido } from '@/components/campo-endereco';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Usuario } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const ROTULO_PAPEL: Record<Usuario['papel'], string> = {
  cliente: 'Cliente',
  restaurante: 'Dono de restaurante',
  entregador: 'Entregador',
  funcionario: 'Profissional de restaurante',
  admin: 'Administrador do PedeAí',
  gestor: 'Gestor do PedeAí (só consulta)',
};

/** Meu perfil: nome e, para o cliente, o endereço de entrega salvo. O celular é o do login. */
export default function MeuPerfil() {
  const { token, usuario, atualizarUsuario } = useExigirLogin('restaurante');
  if (!token || !usuario) {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }
  return <Formulario token={token} usuario={usuario} aoSalvar={atualizarUsuario} />;
}

function Formulario({ token, usuario, aoSalvar }: { token: string; usuario: Usuario; aoSalvar: () => Promise<void> }) {
  const tema = useTheme();
  const [nome, setNome] = useState(usuario.nome);
  const [endereco, setEndereco] = useState<EnderecoEscolhido>({
    endereco: usuario.endereco ?? '',
    latitude: usuario.latitude ?? null,
    longitude: usuario.longitude ?? null,
  });
  const [complemento, setComplemento] = useState(usuario.complemento ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const comEndereco = usuario.papel === 'cliente';
  const celular = mascaraCelular(usuario.telefone.replace('+55', ''));

  if (usuario.mascarado) {
    return (
      <Tela>
        <Cartao>
          <ThemedText type="smallBold">{usuario.nome}</ThemedText>
          <ThemedText type="small">Celular: {celular}</ThemedText>
          {usuario.endereco ? <ThemedText type="small">Endereço: {usuario.endereco}</ThemedText> : null}
        </Cartao>
        <ThemedText type="small" themeColor="textSecondary">
          Você entrou só com o celular, então parte dos seus dados fica escondida. Para ver e mudar tudo, saia e entre
          de novo com a senha ou com o código por SMS.
        </ThemedText>
      </Tela>
    );
  }

  const nomeOk = nome.trim().length >= 3;

  async function salvar() {
    setErro(null);
    setSalvo(false);
    setSalvando(true);
    try {
      await api<Usuario>('/auth/eu', {
        metodo: 'PATCH',
        token,
        corpo: {
          nome: nome.trim(),
          ...(comEndereco
            ? {
                endereco: endereco.endereco.trim() || null,
                complemento: complemento.trim() || null,
                ...(endereco.latitude != null && endereco.longitude != null
                  ? { latitude: endereco.latitude, longitude: endereco.longitude }
                  : {}),
              }
            : {}),
        },
      });
      await aoSalvar();
      setSalvo(true);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Tela>
      <Campo
        rotulo="Nome completo"
        autoComplete="name"
        autoCapitalize="words"
        value={nome}
        onChangeText={(t) => {
          setNome(t);
          setSalvo(false);
        }}
        dica={nome.trim() && !nomeOk ? 'Informe seu nome completo.' : undefined}
      />
      <Cartao>
        <ThemedText type="small" themeColor="textSecondary">
          Celular
        </ThemedText>
        <ThemedText>{celular}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Tipo de conta
        </ThemedText>
        <ThemedText>{ROTULO_PAPEL[usuario.papel]}</ThemedText>
      </Cartao>
      {comEndereco ? (
        <>
          <CampoEndereco
            valor={endereco}
            aoMudar={(v) => {
              setEndereco(v);
              setSalvo(false);
            }}
            token={token}
          />
          <Campo
            rotulo="Complemento"
            placeholder="Ex.: Apto 101, bloco B"
            value={complemento}
            onChangeText={(t) => {
              setComplemento(t);
              setSalvo(false);
            }}
          />
        </>
      ) : null}
      <Erro mensagem={erro} />
      {salvo ? (
        <ThemedText type="small" style={{ color: tema.success }} accessibilityLiveRegion="polite">
          Perfil salvo.
        </ThemedText>
      ) : null}
      <Botao titulo="Salvar" onPress={salvar} carregando={salvando} desativado={!nomeOk} />
    </Tela>
  );
}
