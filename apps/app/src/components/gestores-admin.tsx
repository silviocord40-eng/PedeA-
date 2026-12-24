import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, CampoSenha, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Gestor } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';

const VAZIO = { nome: '', telefone: '', senha: '' };
const digitos = (t: string) => t.replace(/\D/g, '');

/** Gestores: pessoas que o administrador cadastra para consultar o painel, sem alterar nada. */
export function GestoresAdmin() {
  const { token } = useSessao();
  const tema = useTheme();
  const [lista, setLista] = useState<Gestor[] | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setLista(await api<Gestor[]>('/admin/gestores', { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );

  async function executar(fn: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
      await carregar();
      return true;
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function limpar() {
    setForm(VAZIO);
    setEditando(null);
  }

  async function salvar() {
    const certo = await executar(() =>
      api(editando ? `/admin/gestores/${editando}` : '/admin/gestores', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo: {
          nome: form.nome.trim(),
          telefone: digitos(form.telefone),
          ...(form.senha ? { senha: form.senha } : {}),
        },
      }),
    );
    if (certo) limpar();
  }

  const completo =
    form.nome.trim().length >= 3 &&
    digitos(form.telefone).length === 11 &&
    (form.senha ? form.senha.length >= 6 : !!editando);

  return (
    <View style={{ gap: Spacing.three }}>
      <ThemedText type="small" themeColor="textSecondary">
        O gestor entra em “Administrador” com o celular e a senha dele e vê o painel e os restaurantes. Ele não aprova,
        não suspende e não muda nada.
      </ThemedText>
      <Cartao>
        <ThemedText type="smallBold">{editando ? 'Editar gestor' : 'Novo gestor'}</ThemedText>
        <Campo
          rotulo="Nome"
          autoCapitalize="words"
          value={form.nome}
          onChangeText={(nome) => setForm((f) => ({ ...f, nome }))}
        />
        <Campo
          rotulo="Celular"
          placeholder="(27) 99999-0000"
          keyboardType="phone-pad"
          value={form.telefone}
          onChangeText={(t) => setForm((f) => ({ ...f, telefone: mascaraCelular(t) }))}
        />
        <CampoSenha
          rotulo={editando ? 'Nova senha (deixe vazio para manter)' : 'Senha'}
          placeholder="Pelo menos 6 letras ou números"
          autoComplete="new-password"
          value={form.senha}
          onChangeText={(senha) => setForm((f) => ({ ...f, senha }))}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo={editando ? 'Salvar alterações' : 'Cadastrar gestor'}
          carregando={ocupado}
          desativado={!completo}
          onPress={salvar}
        />
        {editando ? <Botao titulo="Cancelar edição" variante="secundario" onPress={limpar} /> : null}
      </Cartao>

      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? <ThemedText themeColor="textSecondary">Nenhum gestor cadastrado.</ThemedText> : null}
      {lista?.map((g) => (
        <Cartao key={g.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold">{g.nome}</ThemedText>
              <ThemedText type="small">{mascaraCelular(g.telefone.replace('+55', ''))}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {g.habilitado ? 'Pode consultar o painel' : 'Desabilitado: não entra no painel'}
              </ThemedText>
            </View>
            <Switch
              accessibilityLabel={`${g.nome} habilitado`}
              value={g.habilitado}
              disabled={ocupado}
              onValueChange={(habilitado) => {
                void executar(() => api(`/admin/gestores/${g.id}`, { metodo: 'PATCH', token, corpo: { habilitado } }));
              }}
              trackColor={{ true: tema.primary, false: tema.border }}
              thumbColor="#ffffff"
            />
          </View>
          {removendo === g.id ? (
            <ThemedText type="small" style={{ color: tema.danger }}>
              Remover {g.nome}? O acesso acaba na hora.
            </ThemedText>
          ) : null}
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={removendo === g.id ? 'Voltar' : 'Editar'}
                variante="secundario"
                onPress={() => {
                  if (removendo === g.id) return setRemovendo(null);
                  setErro(null);
                  setEditando(g.id);
                  setForm({ nome: g.nome, telefone: mascaraCelular(g.telefone.replace('+55', '')), senha: '' });
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={removendo === g.id ? 'Sim, remover' : 'Remover'}
                variante={removendo === g.id ? 'primario' : 'secundario'}
                carregando={ocupado && removendo === g.id}
                onPress={async () => {
                  if (removendo !== g.id) return setRemovendo(g.id);
                  if (editando === g.id) limpar();
                  await executar(() => api(`/admin/gestores/${g.id}`, { metodo: 'DELETE', token }));
                  setRemovendo(null);
                }}
              />
            </View>
          </View>
        </Cartao>
      ))}
    </View>
  );
}
