import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Fornecedor } from '@/lib/api';
import { mascaraCnpj, mascaraTelefone } from '@/lib/formatar';
import { ligar } from '@/lib/mapa';
import { useExigirLogin } from '@/lib/use-exigir-login';

const VAZIO = { nome: '', cnpj: '', telefone: '' };
const digitos = (t: string) => t.replace(/\D/g, '');

/** Fornecedores do restaurante. Aparecem para escolher ao lançar uma despesa com nota fiscal. */
export default function FornecedoresTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [lista, setLista] = useState<Fornecedor[] | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setLista(await api<Fornecedor[]>('/restaurantes/meu/fornecedores', { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const tel = digitos(form.telefone);
  const completo = form.nome.trim() && digitos(form.cnpj).length === 14 && (!tel || tel.length >= 10);

  async function chamar(fn: () => Promise<unknown>) {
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

  async function salvar() {
    const ok = await chamar(() =>
      api(editando ? `/restaurantes/meu/fornecedores/${editando}` : '/restaurantes/meu/fornecedores', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo: { nome: form.nome.trim(), cnpj: digitos(form.cnpj), telefone: tel || null },
      }),
    );
    if (ok) {
      setForm(VAZIO);
      setEditando(null);
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Fornecedores</ThemedText>
      <ThemedText themeColor="textSecondary">
        Cadastre quem vende para o restaurante. Ao lançar uma despesa, escolha o fornecedor e informe a nota fiscal.
      </ThemedText>

      <Cartao>
        <ThemedText type="smallBold">{editando ? 'Editar fornecedor' : 'Novo fornecedor'}</ThemedText>
        <Campo
          rotulo="Nome"
          placeholder="Ex.: Distribuidora Sol"
          autoCapitalize="words"
          value={form.nome}
          onChangeText={(nome) => setForm((f) => ({ ...f, nome }))}
        />
        <Campo
          rotulo="CNPJ"
          placeholder="00.000.000/0000-00"
          keyboardType="number-pad"
          value={form.cnpj}
          onChangeText={(t) => setForm((f) => ({ ...f, cnpj: mascaraCnpj(t) }))}
        />
        <Campo
          rotulo="Telefone (opcional)"
          placeholder="(27) 3333-4444"
          keyboardType="phone-pad"
          value={form.telefone}
          onChangeText={(t) => setForm((f) => ({ ...f, telefone: mascaraTelefone(t) }))}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo={editando ? 'Salvar alterações' : 'Cadastrar fornecedor'}
          onPress={salvar}
          carregando={ocupado}
          desativado={!completo}
        />
        {editando ? (
          <Botao
            titulo="Cancelar edição"
            variante="secundario"
            onPress={() => {
              setEditando(null);
              setForm(VAZIO);
            }}
          />
        ) : null}
      </Cartao>

      {!lista ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? (
        <ThemedText themeColor="textSecondary">Nenhum fornecedor cadastrado ainda.</ThemedText>
      ) : null}
      {lista?.length ? (
        <ThemedText type="small" themeColor="textSecondary">
          {lista.length} {lista.length === 1 ? 'fornecedor' : 'fornecedores'}
        </ThemedText>
      ) : null}
      {lista?.map((f) => (
        <Cartao key={f.id}>
          <ThemedText type="smallBold">{f.nome}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            CNPJ {f.cnpj}
          </ThemedText>
          {f.telefone ? (
            <Pressable accessibilityRole="link" onPress={() => ligar(f.telefone!)}>
              <ThemedText type="small" style={{ color: tema.primary }}>
                📞 {mascaraTelefone(f.telefone.replace('+55', ''))}
              </ThemedText>
            </Pressable>
          ) : null}
          {removendo === f.id ? (
            <View style={{ gap: Spacing.one }}>
              <ThemedText type="small" style={{ color: tema.danger }}>
                Remover {f.nome} da lista? As despesas já lançadas continuam com o fornecedor.
              </ThemedText>
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Cancelar" variante="secundario" onPress={() => setRemovendo(null)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao
                    titulo="Sim, remover"
                    onPress={() =>
                      chamar(() => api(`/restaurantes/meu/fornecedores/${f.id}`, { metodo: 'DELETE', token }))
                    }
                  />
                </View>
              </View>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <View style={{ flex: 1 }}>
                <Botao
                  titulo="Editar"
                  variante="secundario"
                  onPress={() => {
                    setEditando(f.id);
                    setRemovendo(null);
                    setForm({
                      nome: f.nome,
                      cnpj: f.cnpj,
                      telefone: f.telefone ? mascaraTelefone(f.telefone.replace('+55', '')) : '',
                    });
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Botao titulo="Remover" variante="secundario" onPress={() => setRemovendo(f.id)} />
              </View>
            </View>
          )}
        </Cartao>
      ))}
    </Tela>
  );
}
