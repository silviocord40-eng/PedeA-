import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, type CategoriaDespesa, type Despesa, ErroApi, type Fornecedor, ROTULO_DESPESA } from '@/lib/api';
import { formatarPreco, mascaraCnpj, mascaraTelefone } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];
const CATEGORIAS = Object.entries(ROTULO_DESPESA).map(([valor, rotulo]) => ({
  valor: valor as CategoriaDespesa,
  rotulo,
}));
const TIPOS = [
  { valor: 'fixa' as const, rotulo: 'Fixa (todo mês)' },
  { valor: 'avulsa' as const, rotulo: 'Avulsa (uma vez)' },
];

const digitos = (t: string) => t.replace(/\D/g, '');
const hojeLocal = () => new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
const nomeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const mesBr = (mes: string) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
const diaBr = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
function somarMes(mes: string, n: number) {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
/** "3.500,00", "3500", "89,9" → centavos. */
function lerValor(texto: string): number | null {
  let t = texto.replace(/R\$|\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return n > 0 ? n : null;
}
/** "05/12/2026" → "2026-12-05". */
function lerDia(texto: string): string | null {
  const m = texto.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? null : iso;
}
function mascaraDia(t: string) {
  const d = t.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

const VAZIO = {
  tipo: 'fixa' as 'fixa' | 'avulsa',
  categoria: null as CategoriaDespesa | null,
  descricao: '',
  valor: '',
  dia: '',
  fornecedorId: null as string | null,
  numeroNf: '',
};

/** Despesas do restaurante, mês a mês. Entram no lucro líquido dos relatórios financeiros. */
export default function DespesasTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [mes, setMes] = useState(hojeLocal().slice(0, 7));
  const [dados, setDados] = useState<{ totalCentavos: number; despesas: Despesa[] } | null>(null);
  const [form, setForm] = useState({ ...VAZIO, dia: diaBr(hojeLocal()) });
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [apagando, setApagando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [novoForn, setNovoForn] = useState<{ nome: string; cnpj: string; telefone: string } | null>(null);
  const [erroForn, setErroForn] = useState<string | null>(null);
  const [salvandoForn, setSalvandoForn] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setDados(await api(`/restaurantes/meu/despesas?mes=${mes}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, mes]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (token)
      api<Fornecedor[]>('/restaurantes/meu/fornecedores', { token })
        .then(setFornecedores)
        .catch(() => {});
  }, [token]);

  const telForn = digitos(novoForn?.telefone ?? '');
  const fornCompleto =
    !!novoForn?.nome.trim() && digitos(novoForn.cnpj).length === 14 && (!telForn || telForn.length >= 10);

  function escolherFornecedor(id: string) {
    setForm((f) => ({
      ...f,
      fornecedorId: id || null,
      categoria: f.categoria ?? (id ? 'fornecedores' : null),
    }));
  }

  /** Cadastra o fornecedor sem sair da despesa e já deixa ele escolhido. */
  async function cadastrarFornecedor() {
    if (!novoForn) return;
    setErroForn(null);
    setSalvandoForn(true);
    try {
      const novo = await api<Fornecedor>('/restaurantes/meu/fornecedores', {
        metodo: 'POST',
        token,
        corpo: { nome: novoForn.nome.trim(), cnpj: digitos(novoForn.cnpj), telefone: telForn || null },
      });
      setFornecedores((l) => [...l, novo]);
      escolherFornecedor(novo.id);
      setNovoForn(null);
    } catch (e) {
      setErroForn(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setSalvandoForn(false);
    }
  }

  const valor = lerValor(form.valor);
  const dia = lerDia(form.dia);
  const completo = !!form.categoria && valor !== null && (form.tipo === 'fixa' || dia !== null);

  function limpar() {
    setEditando(null);
    setForm({ ...VAZIO, dia: diaBr(mes === hojeLocal().slice(0, 7) ? hojeLocal() : `${mes}-01`) });
  }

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
    const corpo = {
      descricao:
        form.descricao.trim() ||
        (form.fornecedorId
          ? `Compra ${fornecedores.find((f) => f.id === form.fornecedorId)?.nome ?? ''}`.trim()
          : ROTULO_DESPESA[form.categoria!]),
      categoria: form.categoria,
      valorCentavos: valor,
      tipo: form.tipo,
      fornecedorId: form.fornecedorId,
      numeroNf: form.numeroNf.trim() || null,
      // A fixa começa no mês que está na tela (ou mantém o início, ao editar).
      data:
        form.tipo === 'avulsa'
          ? dia
          : editando
            ? (dados?.despesas.find((d) => d.id === editando)?.data.slice(0, 7) ?? mes)
            : mes,
    };
    const ok = await chamar(() =>
      api(editando ? `/restaurantes/meu/despesas/${editando}` : '/restaurantes/meu/despesas', {
        metodo: editando ? 'PATCH' : 'POST',
        token,
        corpo,
      }),
    );
    if (ok) limpar();
  }

  function editar(d: Despesa) {
    setApagando(null);
    setEditando(d.id);
    setForm({
      tipo: d.tipo,
      categoria: d.categoria,
      descricao: d.descricao,
      valor: (d.valorCentavos / 100).toFixed(2).replace('.', ','),
      dia: d.tipo === 'avulsa' ? diaBr(d.data) : diaBr(hojeLocal()),
      fornecedorId: d.fornecedorId,
      numeroNf: d.numeroNf ?? '',
    });
    // Fornecedor removido da lista: mostra na escolha para não perder a ligação.
    if (d.fornecedor && !fornecedores.some((f) => f.id === d.fornecedor!.id)) {
      setFornecedores((l) => [...l, d.fornecedor!]);
    }
  }

  const fixas = dados?.despesas.filter((d) => d.tipo === 'fixa') ?? [];
  const avulsas = dados?.despesas.filter((d) => d.tipo === 'avulsa') ?? [];
  const soma = (l: Despesa[]) => l.reduce((t, d) => t + d.valorCentavos, 0);

  return (
    <Tela>
      <ThemedText type="subtitle">Despesas</ThemedText>
      <ThemedText themeColor="textSecondary">
        Lance os gastos do restaurante. Eles entram no lucro líquido dos relatórios financeiros.
      </ThemedText>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
          onPress={() => setMes(somarMes(mes, -1))}
          hitSlop={10}>
          <ThemedText type="subtitle" style={{ color: tema.primary }}>
            ‹
          </ThemedText>
        </Pressable>
        <ThemedText type="smallBold" style={{ flex: 1, textAlign: 'center', textTransform: 'capitalize' }}>
          {nomeMes(mes)}
        </ThemedText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
          onPress={() => setMes(somarMes(mes, 1))}
          hitSlop={10}>
          <ThemedText type="subtitle" style={{ color: tema.primary }}>
            ›
          </ThemedText>
        </Pressable>
      </View>

      <Cartao>
        <ThemedText type="small" themeColor="textSecondary">
          Total de despesas do mês
        </ThemedText>
        <ThemedText type="title">{dados ? formatarPreco(dados.totalCentavos) : '…'}</ThemedText>
        {dados ? (
          <ThemedText type="small" themeColor="textSecondary">
            Fixas {formatarPreco(soma(fixas))} · Avulsas {formatarPreco(soma(avulsas))}
          </ThemedText>
        ) : null}
        <Pressable accessibilityRole="link" onPress={() => router.push('/restaurante/metricas')}>
          <ThemedText type="small" style={{ color: tema.primary }}>
            Ver o lucro líquido nos relatórios
          </ThemedText>
        </Pressable>
      </Cartao>

      <Cartao>
        <ThemedText type="smallBold">{editando ? 'Editar despesa' : 'Nova despesa'}</ThemedText>
        <Pilulas opcoes={TIPOS} valor={form.tipo} aoEscolher={(tipo) => setForm((f) => ({ ...f, tipo }))} />
        <ThemedText type="small" themeColor="textSecondary">
          {form.tipo === 'fixa'
            ? `Repete todo mês${editando ? '' : `, a partir de ${mesBr(mes)}`}. Ex.: aluguel, folha, internet.`
            : 'Um gasto de um dia só. Ex.: conserto, compra no mercado.'}
        </ThemedText>
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold">Categoria</ThemedText>
          <Pilulas
            opcoes={CATEGORIAS}
            valor={form.categoria}
            aoEscolher={(categoria) => setForm((f) => ({ ...f, categoria }))}
          />
        </View>
        <Campo
          rotulo="Descrição (opcional)"
          placeholder={
            form.fornecedorId
              ? `Compra ${fornecedores.find((f) => f.id === form.fornecedorId)?.nome ?? ''}`
              : form.categoria
                ? ROTULO_DESPESA[form.categoria]
                : 'Ex.: Conta de luz de dezembro'
          }
          value={form.descricao}
          onChangeText={(descricao) => setForm((f) => ({ ...f, descricao }))}
        />
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="smallBold">Fornecedor (opcional)</ThemedText>
          {fornecedores.length ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Escolha um fornecedor já cadastrado:
              </ThemedText>
              <Pilulas
                opcoes={[
                  { valor: '', rotulo: 'Nenhum' },
                  // Em ordem alfabética, para o dono achar o fornecedor rápido.
                  ...[...fornecedores]
                    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }))
                    .map((f) => ({ valor: f.id, rotulo: f.nome })),
                ]}
                valor={form.fornecedorId ?? ''}
                aoEscolher={escolherFornecedor}
              />
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              Nenhum fornecedor cadastrado ainda.
            </ThemedText>
          )}
          {novoForn ? (
            <View
              style={{
                gap: Spacing.two,
                borderWidth: 1,
                borderColor: tema.border,
                borderRadius: Spacing.two,
                padding: Spacing.two,
              }}>
              <ThemedText type="smallBold">Cadastrar fornecedor</ThemedText>
              <Campo
                rotulo="Nome"
                placeholder="Ex.: Distribuidora Sol"
                autoCapitalize="words"
                value={novoForn.nome}
                onChangeText={(nome) => setNovoForn((n) => n && { ...n, nome })}
              />
              <Campo
                rotulo="CNPJ"
                placeholder="00.000.000/0000-00"
                keyboardType="number-pad"
                value={novoForn.cnpj}
                onChangeText={(t) => setNovoForn((n) => n && { ...n, cnpj: mascaraCnpj(t) })}
              />
              <Campo
                rotulo="Telefone (opcional)"
                placeholder="(27) 3333-4444"
                keyboardType="phone-pad"
                value={novoForn.telefone}
                onChangeText={(t) => setNovoForn((n) => n && { ...n, telefone: mascaraTelefone(t) })}
              />
              <Erro mensagem={erroForn} />
              <Botao
                titulo="Salvar fornecedor"
                onPress={cadastrarFornecedor}
                carregando={salvandoForn}
                desativado={!fornCompleto}
              />
              <Botao
                titulo="Cancelar"
                variante="secundario"
                onPress={() => {
                  setNovoForn(null);
                  setErroForn(null);
                }}
              />
            </View>
          ) : (
            <Botao
              titulo="+ Cadastrar novo fornecedor"
              variante="secundario"
              onPress={() => setNovoForn({ nome: '', cnpj: '', telefone: '' })}
            />
          )}
        </View>
        <Campo
          rotulo="Número da NF (opcional)"
          placeholder="Ex.: 000123"
          value={form.numeroNf}
          onChangeText={(numeroNf) => setForm((f) => ({ ...f, numeroNf }))}
        />
        <Campo
          rotulo={
            form.fornecedorId || form.numeroNf.trim()
              ? 'Valor da NF (R$)'
              : form.tipo === 'fixa'
                ? 'Valor por mês (R$)'
                : 'Valor (R$)'
          }
          placeholder="Ex.: 3.500,00"
          keyboardType="decimal-pad"
          value={form.valor}
          onChangeText={(v) => setForm((f) => ({ ...f, valor: v }))}
          dica={form.valor && valor === null ? 'Use só números, ex.: 3500 ou 3.500,00.' : undefined}
        />
        {form.tipo === 'avulsa' ? (
          <Campo
            rotulo="Data"
            placeholder="DD/MM/AAAA"
            keyboardType="number-pad"
            value={form.dia}
            onChangeText={(t) => setForm((f) => ({ ...f, dia: mascaraDia(t) }))}
            dica={form.dia && !dia ? 'Use DD/MM/AAAA.' : undefined}
          />
        ) : null}
        <Erro mensagem={erro} />
        <Botao
          titulo={editando ? 'Salvar alterações' : 'Adicionar despesa'}
          onPress={salvar}
          carregando={ocupado}
          desativado={!completo}
        />
        {editando ? <Botao titulo="Cancelar edição" variante="secundario" onPress={limpar} /> : null}
      </Cartao>

      {!dados ? <ActivityIndicator /> : null}
      {dados && dados.despesas.length === 0 ? (
        <ThemedText themeColor="textSecondary">Nenhuma despesa em {nomeMes(mes)}.</ThemedText>
      ) : null}
      {[
        { titulo: 'Fixas', lista: fixas },
        { titulo: 'Avulsas', lista: avulsas },
      ].map(({ titulo, lista }) =>
        lista.length ? (
          <Cartao key={titulo}>
            <ThemedText type="smallBold">
              {titulo} · {formatarPreco(soma(lista))}
            </ThemedText>
            {lista.map((d) => (
              <View
                key={d.id}
                style={{ gap: Spacing.one, borderTopWidth: 1, borderTopColor: tema.border, paddingTop: Spacing.two }}>
                <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                  <View style={{ flex: 1 }}>
                    <ThemedText>{d.descricao}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {ROTULO_DESPESA[d.categoria]} ·{' '}
                      {d.tipo === 'fixa'
                        ? `todo mês desde ${mesBr(d.data)}${d.fimMes ? ` até ${mesBr(d.fimMes)}` : ''}`
                        : diaBr(d.data)}
                    </ThemedText>
                    {d.fornecedor || d.numeroNf ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {[
                          d.fornecedor ? `${d.fornecedor.nome} (CNPJ ${d.fornecedor.cnpj})` : null,
                          d.numeroNf ? `NF ${d.numeroNf}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </ThemedText>
                    ) : null}
                  </View>
                  <ThemedText type="smallBold">{formatarPreco(d.valorCentavos)}</ThemedText>
                </View>
                {apagando === d.id ? (
                  <View style={{ gap: Spacing.one }}>
                    <ThemedText type="small" style={{ color: tema.danger }}>
                      Excluir apaga a despesa de todos os meses, inclusive dos relatórios passados.
                      {d.tipo === 'fixa' ? ' Para só parar de contar daqui para frente, use "Encerrar".' : ''}
                    </ThemedText>
                    <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                      <View style={{ flex: 1 }}>
                        <Botao titulo="Cancelar" variante="secundario" onPress={() => setApagando(null)} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Botao
                          titulo="Sim, excluir"
                          onPress={() =>
                            chamar(() => api(`/restaurantes/meu/despesas/${d.id}`, { metodo: 'DELETE', token }))
                          }
                        />
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: Spacing.three }}>
                    <Pressable accessibilityRole="button" onPress={() => editar(d)}>
                      <ThemedText type="small" style={{ color: tema.primary }}>
                        Editar
                      </ThemedText>
                    </Pressable>
                    {d.tipo === 'fixa' && !d.fimMes ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          chamar(() =>
                            api(`/restaurantes/meu/despesas/${d.id}`, {
                              metodo: 'PATCH',
                              token,
                              corpo: { fimMes: mes },
                            }),
                          )
                        }>
                        <ThemedText type="small" style={{ color: tema.primary }}>
                          Encerrar em {mesBr(mes)}
                        </ThemedText>
                      </Pressable>
                    ) : null}
                    <Pressable accessibilityRole="button" onPress={() => setApagando(d.id)}>
                      <ThemedText type="small" style={{ color: tema.danger }}>
                        Excluir
                      </ThemedText>
                    </Pressable>
                  </View>
                )}
              </View>
            ))}
          </Cartao>
        ) : null,
      )}
    </Tela>
  );
}
