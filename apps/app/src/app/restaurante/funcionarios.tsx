import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { CampoFoto, Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type Cargo, ErroApi, type Funcionario, type MeuRestaurante, nomeDoCargo, ROTULO_CARGO } from '@/lib/api';
import { mascaraCelular } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const VAZIO = {
  nome: '',
  telefone: '',
  cargo: null as Cargo | null,
  cargoDescricao: '',
  funcaoDescricao: '',
  endereco: '',
  comissao: '',
  fotoUrl: null as string | null,
};

const CARGOS = Object.entries(ROTULO_CARGO).map(([valor, rotulo]) => ({ valor: valor as Cargo, rotulo }));

/** "10" ou "2,5" → 10 ou 2.5. Vazio → null. undefined = inválido. */
function lerComissao(texto: string): number | null | undefined {
  const t = texto.trim().replace('%', '').replace(',', '.');
  if (!t) return null;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 30 ? n : undefined;
}

const formatarComissao = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** Equipe do restaurante: cargos e, se o restaurante quiser, a comissão dos garçons. */
export default function FuncionariosTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [lista, setLista] = useState<Funcionario[] | null>(null);
  const [comComissao, setComComissao] = useState<boolean | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const [equipe, loja] = await Promise.all([
        api<Funcionario[]>('/restaurantes/meu/funcionarios', { token }),
        api<MeuRestaurante>('/restaurantes/meu', { token }),
      ]);
      setLista(equipe);
      setComComissao(loja.comissaoGarcons);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function ligarComissao(ligar: boolean) {
    setErro(null);
    setComComissao(ligar);
    try {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { comissaoGarcons: ligar } });
    } catch (e) {
      setComComissao(!ligar);
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  const garcom = form.cargo === 'garcom';
  const comissao = lerComissao(form.comissao);
  const completo =
    form.nome.trim() &&
    form.cargo &&
    (form.cargo !== 'outro' || form.cargoDescricao.trim()) &&
    (!form.telefone || form.telefone.replace(/\D/g, '').length === 11) &&
    (!garcom || !comComissao || comissao !== undefined);

  async function salvar() {
    setErro(null);
    setOcupado(true);
    try {
      await api(editando ? `/restaurantes/meu/funcionarios/${editando}` : '/restaurantes/meu/funcionarios', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo: {
          nome: form.nome,
          telefone: form.telefone.replace(/\D/g, '') || null,
          cargo: form.cargo,
          cargoDescricao: form.cargo === 'outro' ? form.cargoDescricao : null,
          funcaoDescricao: form.funcaoDescricao.trim() || null,
          endereco: form.endereco.trim() || null,
          // Com a comissão desligada, o valor guardado não muda.
          ...(garcom && comComissao ? { comissaoPercentual: comissao ?? null } : {}),
          fotoUrl: form.fotoUrl,
        },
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
      await api(`/restaurantes/meu/funcionarios/${id}`, { metodo: 'DELETE', token });
      if (editando === id) {
        setEditando(null);
        setForm(VAZIO);
      }
      await carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Profissionais</ThemedText>
      <ThemedText themeColor="textSecondary">
        Sua equipe e a função de cada um. Os entregadores têm cadastro próprio, na tela Entregadores.
      </ThemedText>

      <Cartao>
        <ThemedText type="smallBold">{editando ? 'Editar profissional' : 'Novo profissional'}</ThemedText>
        <Campo
          rotulo="Nome"
          value={form.nome}
          onChangeText={(nome) => setForm((f) => ({ ...f, nome }))}
          autoCapitalize="words"
        />
        <Campo
          rotulo="Celular (opcional)"
          placeholder="(27) 99999-0000"
          keyboardType="phone-pad"
          value={form.telefone}
          onChangeText={(t) => setForm((f) => ({ ...f, telefone: mascaraCelular(t) }))}
        />
        <Campo
          rotulo="Endereço (opcional)"
          placeholder="Rua, número, bairro"
          value={form.endereco}
          onChangeText={(endereco) => setForm((f) => ({ ...f, endereco }))}
        />
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold">Função</ThemedText>
          <Pilulas opcoes={CARGOS} valor={form.cargo} aoEscolher={(cargo) => setForm((f) => ({ ...f, cargo }))} />
        </View>
        {form.cargo === 'outro' ? (
          <Campo
            rotulo="Nome da função"
            placeholder="Ex.: Barman"
            value={form.cargoDescricao}
            onChangeText={(cargoDescricao) => setForm((f) => ({ ...f, cargoDescricao }))}
          />
        ) : null}
        <Campo
          rotulo="Descrição da função (opcional)"
          placeholder="Ex.: Atende as mesas do salão e do deck, abre e fecha as contas."
          value={form.funcaoDescricao}
          onChangeText={(funcaoDescricao) => setForm((f) => ({ ...f, funcaoDescricao }))}
          multiline
        />
        {garcom ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={{ flex: 1, gap: Spacing.half }}>
              <ThemedText type="smallBold">Comissão dos garçons</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {comComissao
                  ? 'Ligada: cada garçom ganha a porcentagem dele sobre os pedidos das mesas que atende.'
                  : 'Desligada: o restaurante não paga comissão aos garçons.'}
              </ThemedText>
            </View>
            {comComissao === null ? (
              <ActivityIndicator />
            ) : (
              <Switch
                accessibilityLabel="Trabalhar com comissão dos garçons"
                value={comComissao}
                onValueChange={ligarComissao}
                trackColor={{ true: tema.primary, false: tema.border }}
                thumbColor="#ffffff"
              />
            )}
          </View>
        ) : null}
        {garcom && comComissao ? (
          <Campo
            rotulo="Comissão do garçom (%)"
            placeholder="Ex.: 10"
            keyboardType="decimal-pad"
            value={form.comissao}
            onChangeText={(comissao) => setForm((f) => ({ ...f, comissao }))}
            dica={
              comissao === undefined
                ? 'Use um número de 0 a 30, ex.: 10 ou 2,5.'
                : 'Sobre o valor dos pedidos de mesa que ele atender. Deixe vazio se não tiver.'
            }
          />
        ) : null}
        <CampoFoto
          rotulo="Foto (opcional)"
          valor={form.fotoUrl}
          aoMudar={(fotoUrl) => setForm((f) => ({ ...f, fotoUrl }))}
        />
        <Erro mensagem={erro} />
        <Botao
          titulo={editando ? 'Salvar alterações' : 'Cadastrar profissional'}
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
        <ThemedText themeColor="textSecondary">Nenhum profissional cadastrado ainda.</ThemedText>
      ) : null}
      {lista?.map((f) => (
        <Cartao key={f.id}>
          <View style={{ flexDirection: 'row', gap: Spacing.three, alignItems: 'center' }}>
            <Miniatura url={f.fotoUrl} rotulo={f.nome} tamanho={56} redonda />
            <View style={{ flex: 1, gap: Spacing.half }}>
              <ThemedText type="smallBold">{f.nome}</ThemedText>
              <ThemedText type="small">
                {nomeDoCargo(f)}
                {comComissao && f.cargo === 'garcom' && f.comissaoPercentual
                  ? ` · comissão ${formatarComissao(f.comissaoPercentual)}`
                  : ''}
              </ThemedText>
              {f.funcaoDescricao ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {f.funcaoDescricao}
                </ThemedText>
              ) : null}
              {f.telefone || f.endereco ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {[f.telefone ? mascaraCelular(f.telefone.replace('+55', '')) : null, f.endereco]
                    .filter(Boolean)
                    .join(' · ')}
                </ThemedText>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo="Editar"
                variante="secundario"
                onPress={() => {
                  setEditando(f.id);
                  setForm({
                    nome: f.nome,
                    telefone: f.telefone ? mascaraCelular(f.telefone.replace('+55', '')) : '',
                    cargo: f.cargo,
                    cargoDescricao: f.cargoDescricao ?? '',
                    funcaoDescricao: f.funcaoDescricao ?? '',
                    endereco: f.endereco ?? '',
                    comissao: f.comissaoPercentual ? String(f.comissaoPercentual).replace('.', ',') : '',
                    fotoUrl: f.fotoUrl,
                  });
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Remover" variante="secundario" onPress={() => remover(f.id)} />
            </View>
          </View>
        </Cartao>
      ))}
    </Tela>
  );
}
