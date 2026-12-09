import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CampoFoto, Miniatura } from '@/components/campo-foto';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, type Entregador, ErroApi } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const VAZIO = { nome: '', telefone: '', marcaMoto: '', modeloMoto: '', fotoUrl: null as string | null };

/** Cadastro dos entregadores da equipe do restaurante: nome, telefone e a moto. */
export default function EntregadoresTela() {
  const { token } = useExigirLogin();
  const [lista, setLista] = useState<Entregador[] | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setLista(await api<Entregador[]>('/restaurantes/meu/entregadores', { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function salvar() {
    setErro(null);
    setOcupado(true);
    try {
      await api(editando ? `/restaurantes/meu/entregadores/${editando}` : '/restaurantes/meu/entregadores', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo: { ...form, telefone: form.telefone.replace(/\D/g, '') },
      });
      setForm(VAZIO);
      setEditando(null);
      await carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  async function remover(id: string) {
    setErro(null);
    try {
      await api(`/restaurantes/meu/entregadores/${id}`, {
        metodo: 'DELETE',
        token,
      });
      if (editando === id) {
        setEditando(null);
        setForm(VAZIO);
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  const completo =
    form.nome.trim() &&
    form.telefone.replace(/\D/g, '').length === 11 &&
    form.marcaMoto.trim() &&
    form.modeloMoto.trim();

  return (
    <Tela>
      <ThemedText type="subtitle">Entregadores</ThemedText>
      <ThemedText themeColor="textSecondary">
        Sua equipe de entrega. Ao despachar um pedido, você escolhe quem leva, e o cliente vê o nome, a foto e a moto.
      </ThemedText>

      <Cartao>
        <ThemedText type="smallBold">{editando ? 'Editar entregador' : 'Novo entregador'}</ThemedText>
        <Campo
          rotulo="Nome"
          value={form.nome}
          onChangeText={(nome) => setForm((f) => ({ ...f, nome }))}
          autoCapitalize="words"
        />
        <Campo
          rotulo="Telefone"
          placeholder="(27) 99999-0000"
          keyboardType="phone-pad"
          value={form.telefone}
          onChangeText={(t) => setForm((f) => ({ ...f, telefone: mascaraCelular(t) }))}
        />
        <Campo
          rotulo="Marca da moto"
          placeholder="Ex.: Honda"
          value={form.marcaMoto}
          onChangeText={(marcaMoto) => setForm((f) => ({ ...f, marcaMoto }))}
        />
        <Campo
          rotulo="Modelo da moto"
          placeholder="Ex.: CG 160"
          value={form.modeloMoto}
          onChangeText={(modeloMoto) => setForm((f) => ({ ...f, modeloMoto }))}
        />
        <CampoFoto
          rotulo="Foto do entregador (opcional)"
          valor={form.fotoUrl}
          aoMudar={(fotoUrl) => setForm((f) => ({ ...f, fotoUrl }))}
          dica="O cliente vê a foto ao acompanhar a entrega."
        />
        <Erro mensagem={erro} />
        <Botao
          titulo={editando ? 'Salvar alterações' : 'Cadastrar entregador'}
          carregando={ocupado}
          desativado={!completo}
          onPress={salvar}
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
        <ThemedText themeColor="textSecondary">Nenhum entregador cadastrado ainda.</ThemedText>
      ) : null}
      {lista?.map((e) => (
        <Cartao key={e.id}>
          <View style={{ flexDirection: 'row', gap: Spacing.three, alignItems: 'center' }}>
            <Miniatura url={e.fotoUrl} rotulo={e.nome} tamanho={56} redonda />
            <View style={{ flex: 1, gap: Spacing.half }}>
              <ThemedText type="smallBold">{e.nome}</ThemedText>
              <ThemedText type="small">{mascaraCelular(e.telefone.replace('+55', ''))}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Moto: {[e.marcaMoto, e.modeloMoto].filter(Boolean).join(' ') || 'não informada'}
              </ThemedText>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo="Editar"
                variante="secundario"
                onPress={() => {
                  setEditando(e.id);
                  setForm({
                    nome: e.nome,
                    telefone: mascaraCelular(e.telefone.replace('+55', '')),
                    marcaMoto: e.marcaMoto ?? '',
                    modeloMoto: e.modeloMoto ?? '',
                    fotoUrl: e.fotoUrl,
                  });
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Remover" variante="secundario" onPress={() => remover(e.id)} />
            </View>
          </View>
        </Cartao>
      ))}
    </Tela>
  );
}
