import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { BloqueiosDoProfissional } from '@/components/bloqueios-profissional';
import { CampoFoto, Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, CampoSenha, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Area,
  AREAS,
  type Cargo,
  ErroApi,
  type FuncaoCriada,
  type Funcionario,
  type MeuRestaurante,
  nomeDoCargo,
  ROTULO_AREA,
  ROTULO_CARGO,
} from '@/lib/api';
import { formatarPreco, lerValor, mascaraCelular, precoParaCampo, quando } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const VAZIO = {
  nome: '',
  telefone: '',
  cargo: null as Cargo | null,
  cargoDescricao: '',
  funcaoId: null as string | null,
  funcaoDescricao: '',
  /** Acessos escolhidos só para esta pessoa; null = segue os da função. */
  areas: null as Area[] | null,
  endereco: '',
  comissao: '',
  salario: '',
  fotoUrl: null as string | null,
  senha: '',
  temAcesso: false,
  marcaMoto: '',
  modeloMoto: '',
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
  const [funcoes, setFuncoes] = useState<FuncaoCriada[]>([]);
  const [permissoes, setPermissoes] = useState<Partial<Record<Cargo, Area[]>>>({});
  const [form, setForm] = useState(VAZIO);
  const [editando, setEditando] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [bloqueando, setBloqueando] = useState<string | null>(null);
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
      setFuncoes(loja.funcoes ?? []);
      setPermissoes(loja.permissoesCargos ?? {});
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

  // Acessos da função escolhida (criada pelo dono ou pronta do PedeAí).
  const funcaoEscolhida = form.funcaoId ? funcoes.find((fn) => fn.id === form.funcaoId) : undefined;
  const areasDaFuncao: Area[] = funcaoEscolhida
    ? funcaoEscolhida.areas
    : form.cargo
      ? (permissoes[form.cargo] ?? [])
      : [];
  const nomeDaFuncao = funcaoEscolhida?.nome ?? (form.cargo === 'outro' ? form.cargoDescricao.trim() : form.cargo ? ROTULO_CARGO[form.cargo] : '');
  const areasDoForm = form.areas ?? areasDaFuncao;
  const primeiroNome = form.nome.trim().split(/\s+/)[0] || 'este profissional';

  function mudarArea(area: Area, ligar: boolean) {
    setForm((f) => {
      const atuais = f.areas ?? areasDaFuncao;
      const novas = ligar ? [...atuais, area] : atuais.filter((a) => a !== area);
      return { ...f, areas: AREAS.filter((a) => novas.includes(a)) };
    });
  }

  const salarioCentavos = form.salario.trim() ? lerValor(form.salario) : null;
  const garcom = form.cargo === 'garcom';
  const entregador = form.cargo === 'entregador';
  const comissao = lerComissao(form.comissao);
  const completo =
    form.nome.trim() &&
    form.cargo &&
    (form.cargo !== 'outro' || form.funcaoId || form.cargoDescricao.trim()) &&
    form.telefone.replace(/\D/g, '').length === 11 &&
    (!garcom || !comComissao || comissao !== undefined) &&
    (!form.salario.trim() || !!salarioCentavos) &&
    // A senha do painel é obrigatória: quem ainda não tem precisa criar uma.
    (form.senha ? form.senha.length >= 6 : !!editando && form.temAcesso);

  async function salvar() {
    setErro(null);
    setOcupado(true);
    try {
      await api(editando ? `/restaurantes/meu/funcionarios/${editando}` : '/restaurantes/meu/funcionarios', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo: {
          nome: form.nome,
          telefone: form.telefone.replace(/\D/g, ''),
          cargo: form.cargo,
          cargoDescricao: form.cargo === 'outro' && !form.funcaoId ? form.cargoDescricao : null,
          funcaoId: form.cargo === 'outro' ? form.funcaoId : null,
          funcaoDescricao: form.funcaoDescricao.trim() || null,
          areas: form.areas,
          endereco: form.endereco.trim() || null,
          // Com a comissão desligada, o valor guardado não muda.
          ...(garcom && comComissao ? { comissaoPercentual: comissao ?? null } : {}),
          salarioCentavos,
          fotoUrl: form.fotoUrl,
          ...(entregador
            ? { marcaMoto: form.marcaMoto.trim() || null, modeloMoto: form.modeloMoto.trim() || null }
            : {}),
          ...(form.senha ? { senha: form.senha } : {}),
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

  async function habilitar(f: Funcionario, habilitado: boolean) {
    setErro(null);
    setLista((l) => l?.map((x) => (x.id === f.id ? { ...x, habilitado } : x)) ?? l);
    try {
      await api(`/restaurantes/meu/funcionarios/${f.id}`, { metodo: 'PATCH', token, corpo: { habilitado } });
    } catch (e) {
      setLista((l) => l?.map((x) => (x.id === f.id ? { ...x, habilitado: !habilitado } : x)) ?? l);
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  function editar(f: Funcionario) {
    setErro(null);
    setRemovendo(null);
    setEditando(f.id);
    setForm({
      nome: f.nome,
      telefone: f.telefone ? mascaraCelular(f.telefone.replace('+55', '')) : '',
      cargo: f.cargo,
      cargoDescricao: f.funcaoId ? '' : (f.cargoDescricao ?? ''),
      funcaoId: f.funcaoId ?? null,
      funcaoDescricao: f.funcaoDescricao ?? '',
      areas: f.areas ?? null,
      endereco: f.endereco ?? '',
      comissao: f.comissaoPercentual ? String(f.comissaoPercentual).replace('.', ',') : '',
      salario: f.salarioCentavos ? precoParaCampo(f.salarioCentavos) : '',
      fotoUrl: f.fotoUrl,
      senha: '',
      temAcesso: !!f.temAcesso,
      marcaMoto: f.marcaMoto ?? '',
      modeloMoto: f.modeloMoto ?? '',
    });
  }

  async function remover(id: string) {
    setErro(null);
    setRemovendo(null);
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

  // O formulário abre no topo para um novo profissional, ou no lugar do cartão de quem está sendo editado.
  const formulario = (
    <Cartao>
      <ThemedText type="smallBold">{editando ? 'Editar profissional' : 'Novo profissional'}</ThemedText>
      <Campo
        rotulo="Nome"
        value={form.nome}
        onChangeText={(nome) => setForm((f) => ({ ...f, nome }))}
        autoCapitalize="words"
      />
      <Campo
        rotulo="Celular"
        placeholder="(27) 99999-0000"
        keyboardType="phone-pad"
        value={form.telefone}
        onChangeText={(t) => setForm((f) => ({ ...f, telefone: mascaraCelular(t) }))}
        dica={
          entregador
            ? 'O entregador entra no app de entregas com este celular.'
            : 'O profissional entra no painel com este celular e a senha.'
        }
      />
      <Campo
        rotulo="Endereço (opcional)"
        placeholder="Rua, número, bairro"
        value={form.endereco}
        onChangeText={(endereco) => setForm((f) => ({ ...f, endereco }))}
      />
      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Função</ThemedText>
        <Pilulas
          opcoes={[...funcoes.map((fn) => ({ valor: `criada:${fn.id}`, rotulo: fn.nome })), ...CARGOS]}
          valor={form.funcaoId ? `criada:${form.funcaoId}` : form.cargo}
          aoEscolher={(v) =>
            setForm((f) =>
              v.startsWith('criada:')
                ? { ...f, cargo: 'outro', funcaoId: v.slice('criada:'.length) }
                : { ...f, cargo: v as Cargo, funcaoId: null },
            )
          }
        />
        <ThemedText type="small" themeColor="textSecondary">
          Para uma função nova (ex.: Barman), escolha “Outro”, escreva o nome e marque os acessos abaixo.
        </ThemedText>
      </View>
      {form.cargo === 'outro' && !form.funcaoId ? (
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
      {form.cargo ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="smallBold">Acessos no painel</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {form.areas
              ? `Acessos escolhidos só para ${primeiroNome}. Mudar a função não muda estes acessos.`
              : `Seguindo os acessos da função${nomeDaFuncao ? ` ${nomeDaFuncao}` : ''}. Mude as chaves para escolher só para ${primeiroNome}.`}
          </ThemedText>
          {AREAS.map((area) => (
            <View key={area} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
              <ThemedText type="small" style={{ flex: 1 }}>
                {ROTULO_AREA[area]}
              </ThemedText>
              <Switch
                accessibilityLabel={`${primeiroNome}: ${ROTULO_AREA[area]}`}
                value={areasDoForm.includes(area)}
                onValueChange={(v) => mudarArea(area, v)}
                trackColor={{ true: tema.primary, false: tema.border }}
                thumbColor="#ffffff"
              />
            </View>
          ))}
          {form.areas ? (
            <Botao
              titulo={`Usar os acessos da função${nomeDaFuncao ? ` ${nomeDaFuncao}` : ''}`}
              variante="secundario"
              onPress={() => setForm((f) => ({ ...f, areas: null }))}
            />
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            Valem quando o profissional entra no painel com o celular e a senha (campo abaixo).
          </ThemedText>
        </View>
      ) : null}
      {entregador ? (
        <>
          <Campo
            rotulo="Marca da moto (opcional)"
            placeholder="Ex.: Honda"
            value={form.marcaMoto}
            onChangeText={(marcaMoto) => setForm((f) => ({ ...f, marcaMoto }))}
          />
          <Campo
            rotulo="Modelo da moto (opcional)"
            placeholder="Ex.: CG 160"
            value={form.modeloMoto}
            onChangeText={(modeloMoto) => setForm((f) => ({ ...f, modeloMoto }))}
            dica="O cliente vê a moto quando o pedido sai para entrega."
          />
        </>
      ) : null}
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
      <Campo
        rotulo="Salário por mês (R$, opcional)"
        placeholder="Ex.: 2.000,00"
        keyboardType="decimal-pad"
        value={form.salario}
        onChangeText={(salario) => setForm((f) => ({ ...f, salario }))}
        dica={
          form.salario.trim() && !salarioCentavos
            ? 'Use só números, ex.: 2000 ou 2.000,00.'
            : 'Só você vê. Entra sozinho todo mês em Despesas, como folha de pagamento. Se você já lança a folha lá, encerre aquela despesa para não contar duas vezes.'
        }
      />
      <CampoSenha
        rotulo={form.temAcesso ? 'Nova senha (deixe vazio para manter)' : 'Senha para entrar no painel'}
        placeholder="Pelo menos 6 letras ou números"
        value={form.senha}
        onChangeText={(senha) => setForm((f) => ({ ...f, senha }))}
        dica={
          !form.temAcesso && !form.senha
            ? 'Obrigatória: crie uma senha para o profissional entrar no painel.'
            : form.senha && form.senha.length < 6
              ? 'A senha precisa ter pelo menos 6 caracteres.'
              : 'Com celular e senha, o profissional entra no PedeAí como "Restaurante" e vê só o que os acessos acima permitem.'
        }
      />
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
  );

  return (
    <Tela>
      <ThemedText type="subtitle">Profissionais</ThemedText>
      <ThemedText themeColor="textSecondary">
        Sua equipe, com a função e os acessos de cada um. Os acessos seguem a função, mas você pode escolher outros só
        para uma pessoa no cadastro dela. Use a chave para desabilitar alguém por um tempo: ele não entra no painel, mas
        continua nos relatórios. Para folga, férias ou um compromisso, use Bloqueios de horário.
      </ThemedText>

      {editando ? null : formulario}

      {!lista ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? (
        <ThemedText themeColor="textSecondary">Nenhum profissional cadastrado ainda.</ThemedText>
      ) : null}
      {lista?.map((f) =>
        editando === f.id ? (
          <View key={f.id}>{formulario}</View>
        ) : (
          <Cartao key={f.id}>
            <View style={{ flexDirection: 'row', gap: Spacing.three, alignItems: 'center' }}>
              <View style={{ opacity: f.habilitado === false ? 0.5 : 1 }}>
                <Miniatura url={f.fotoUrl} rotulo={f.nome} tamanho={56} redonda />
              </View>
              <View style={{ flex: 1, gap: Spacing.half }}>
                <ThemedText type="smallBold">{f.nome}</ThemedText>
                <ThemedText type="small">
                  {nomeDoCargo(f)}
                  {comComissao && f.cargo === 'garcom' && f.comissaoPercentual
                    ? ` · comissão ${formatarComissao(f.comissaoPercentual)}`
                    : ''}
                  {f.cargo === 'entregador' && (f.marcaMoto || f.modeloMoto)
                    ? ` · ${[f.marcaMoto, f.modeloMoto].filter(Boolean).join(' ')}`
                    : ''}
                  {f.salarioCentavos ? ` · salário ${formatarPreco(f.salarioCentavos)}` : ''}
                </ThemedText>
                {f.temAcesso && f.habilitado !== false ? (
                  <ThemedText type="small" style={{ color: tema.success }}>
                    Entra no painel com o celular e a senha
                  </ThemedText>
                ) : null}
                {f.acessos ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {f.acessos.length
                      ? `Acessa: ${f.acessos.map((a) => ROTULO_AREA[a].replace(/ \(.*\)$/, '')).join(', ')}`
                      : 'Sem acesso a nenhuma parte do painel'}
                    {f.areas ? ' (escolhidos só para esta pessoa)' : ''}
                  </ThemedText>
                ) : null}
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
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
              <View style={{ flex: 1 }}>
                <ThemedText type="smallBold">{f.habilitado === false ? 'Desabilitado' : 'Habilitado'}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {f.habilitado === false
                    ? 'Não entra no painel e não pode ser escolhido como garçom. Continua nos relatórios.'
                    : f.bloqueadoAte
                      ? `Com o horário bloqueado até ${quando(f.bloqueadoAte)}.`
                      : 'Trabalhando normalmente.'}
                </ThemedText>
              </View>
              <Switch
                accessibilityLabel={`${f.nome} habilitado`}
                value={f.habilitado !== false}
                onValueChange={(v) => habilitar(f, v)}
                trackColor={{ true: tema.primary, false: tema.border }}
                thumbColor="#ffffff"
              />
            </View>
            {bloqueando === f.id ? (
              <BloqueiosDoProfissional
                profissional={f}
                token={token}
                aoMudar={carregar}
                aoFechar={() => setBloqueando(null)}
              />
            ) : (
              <Botao
                titulo={f.bloqueios?.length ? `Bloqueios de horário (${f.bloqueios.length})` : 'Bloqueios de horário'}
                variante="secundario"
                onPress={() => setBloqueando(f.id)}
              />
            )}
            {f.cargo === 'entregador' && f.entregadorId ? (
              <Botao
                titulo="Entregas e valores a receber"
                variante="secundario"
                onPress={() =>
                  router.push({
                    pathname: '/restaurante/entregador-extrato',
                    params: { id: f.entregadorId!, nome: f.nome },
                  })
                }
              />
            ) : null}
            {removendo === f.id ? (
              <View style={{ gap: Spacing.two }}>
                <ThemedText type="smallBold" style={{ color: tema.danger }}>
                  Você tem certeza que quer deletar esse profissional?
                </ThemedText>
                <ThemedText type="small">
                  Depois de deletado, {f.nome} não aparecerá mais nos relatórios. Se for só por um tempo, use a chave
                  Habilitado.
                  {f.salarioCentavos ? ' O salário deste mês ainda conta nas despesas; o do próximo, não.' : ''}
                </ThemedText>
                <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                  <View style={{ flex: 1 }}>
                    <Botao titulo="Cancelar" variante="secundario" onPress={() => setRemovendo(null)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Botao titulo="Sim, deletar" onPress={() => remover(f.id)} />
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Editar" variante="secundario" onPress={() => editar(f)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Botao titulo="Deletar" variante="secundario" onPress={() => setRemovendo(f.id)} />
                </View>
              </View>
            )}
          </Cartao>
        ),
      )}
    </Tela>
  );
}
