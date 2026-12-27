import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AtivarAvisos } from '@/components/ativar-avisos';
import { BotaoIcone, FaixaFiltro, FiltroDia, SeloAoVivo } from '@/components/filtros-pedidos';
import { PedirMotivo } from '@/components/pedir-motivo';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Entregador,
  ErroApi,
  type Funcionario,
  type MeuRestaurante,
  type Pedido,
  ROTULO_STATUS,
  STATUS_FINAIS,
  type StatusPedido,
  pagaNaEntrega,
  pagaNoLocal,
  resumoPagamento,
} from '@/lib/api';
import { duracao, minutosDesde } from '@/lib/cozinha';
import { diaCurto, diaDe, somarDias } from '@/lib/dias';
import { ligar } from '@/lib/mapa';
import {
  ETAPAS,
  type FiltroModo,
  SITUACOES,
  type Situacao,
  confereSituacao,
  contarPorSituacao,
  etapaDoPedido,
  filtrarModoEBusca,
  ordenarPedidos,
} from '@/lib/painel-pedidos';
import { formatarPreco, mascaraCelular, quando } from '@/lib/formatar';
import { imprimirComanda } from '@/lib/imprimir-comanda';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';
import { usePedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/** Próximo passo de cada pedido no painel do restaurante. */
function proximo(p: Pedido): { status: StatusPedido; titulo: string } | null {
  switch (p.status) {
    // Todo pedido vai sozinho para a cozinha: não há "Aceitar".
    // Na cozinha, começar o preparo e marcar como pronto é só no painel da cozinha.
    case 'pronto':
      if (p.modo === 'mesa') return { status: 'servido', titulo: 'Marcar como servido' };
      if (p.modo === 'balcao') return { status: 'entregue', titulo: 'Entregue ao cliente' };
      if (p.modo === 'retirada') return { status: 'entregue', titulo: 'Cliente retirou' };
      return null;
    default:
      return null;
  }
}

const ROTULO_ETAPA = Object.fromEntries(ETAPAS.map((e) => [e.etapa, e.rotulo]));

const MODOS: { valor: FiltroModo; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Todos' },
  { valor: 'delivery', rotulo: 'Entrega' },
  { valor: 'retirada', rotulo: 'Retirada' },
  { valor: 'mesa', rotulo: 'Mesa' },
  { valor: 'balcao', rotulo: 'Balcão' },
];

export default function PainelPedidos() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [entregadores, setEntregadores] = useState<Entregador[]>([]);
  const [garcons, setGarcons] = useState<Funcionario[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  /** Dia filtrado (AAAA-MM-DD); null é hoje, e vira sozinho à meia-noite. */
  const [diaFiltrado, setDiaFiltrado] = useState<string | null>(null);
  const [situacao, setSituacao] = useState<Situacao>('andamento');
  const [modo, setModo] = useState<FiltroModo>('todos');
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [podeExcluir, setPodeExcluir] = useState(false);
  const [loja, setLoja] = useState<string | null>(null);
  const [atende, setAtende] = useState({ mesa: true, balcao: false });
  const [agora, setAgora] = useState(() => Date.now());

  const hoje = diaDe(agora);
  const pedidoDia = diaFiltrado ?? 'hoje';
  const diaAtual = useRef(pedidoDia);
  diaAtual.current = pedidoDia;

  const carregar = useCallback(async () => {
    if (!token) return;
    // Se a pessoa trocar o dia no meio do caminho, a resposta do dia anterior é descartada.
    const valeAinda = () => diaAtual.current === pedidoDia;
    try {
      const doDia = await api<Pedido[]>(`/restaurantes/meu/pedidos?dia=${pedidoDia}`, { token });
      if (!valeAinda()) return;
      setLista(doDia);
      setErro(null);
    } catch (e) {
      if (valeAinda()) setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, pedidoDia]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useEffect(() => {
    if (token)
      api<Entregador[]>('/restaurantes/meu/entregadores', { token })
        .then(setEntregadores)
        .catch(() => {});
    if (token)
      api<MeuRestaurante>('/restaurantes/meu', { token })
        .then((r) => {
          setPodeExcluir(r.acesso.dono || r.acesso.areas.includes('excluir'));
          setLoja(r.nome);
          setAtende({ mesa: r.atendeMesas, balcao: r.atendeBalcao });
        })
        .catch(() => {});
    if (token)
      api<Funcionario[]>('/restaurantes/meu/funcionarios', { token })
        .then((equipe) => setGarcons(equipe.filter((f) => f.cargo === 'garcom' && f.habilitado !== false && !f.bloqueadoAte)))
        .catch(() => {});
  }, [token]);
  // Tempo real: o servidor avisa na hora de cada pedido novo ou mudança.
  // A conferência periódica fica só de reserva: a cada 10 segundos sem conexão ao vivo, a cada minuto com ela.
  const aoVivo = usePedidosAoVivo(token, carregar);
  useIntervalo(carregar, aoVivo ? 60000 : 10000);
  // O "há quanto tempo" de cada pedido anda sozinho, sem esperar a próxima recarga.
  useIntervalo(() => setAgora(Date.now()), 30000);

  function escolherDia(dia: string) {
    const novo = dia === hoje ? null : dia;
    if (novo === diaFiltrado) return;
    setLista(null);
    setErro(null);
    setDiaFiltrado(novo);
    // Num dia que já passou quase tudo terminou: abre em Todos. Hoje abre no que falta fazer.
    setSituacao(novo ? 'todos' : 'andamento');
  }

  async function atualizar() {
    setAtualizando(true);
    await carregar();
    setAtualizando(false);
  }

  const base = useMemo(() => filtrarModoEBusca(lista ?? [], { modo, busca }), [lista, modo, busca]);
  const contagem = useMemo(() => contarPorSituacao(base), [base]);
  const visiveis = useMemo(() => ordenarPedidos(base.filter((p) => confereSituacao(p, situacao))), [base, situacao]);
  const filtrando = modo !== 'todos' || busca.trim() !== '';
  /** Em hoje, os de dias anteriores que ainda não terminaram. */
  const atrasado = (p: Pedido) => !diaFiltrado && !statusFinal(p.status) && diaDe(p.criadoEm) < hoje;
  const atrasados = (lista ?? []).filter(atrasado).length;

  // Os filtros Mesa e Balcão só aparecem se a loja atende assim ou se ainda há pedido desses na lista.
  const modos = MODOS.filter(
    ({ valor }) => (valor !== 'mesa' && valor !== 'balcao') || atende[valor] || lista?.some((p) => p.modo === valor),
  );

  return (
    <Tela>
      <View style={estilos.topo}>
        <ThemedText type="smallBold" style={{ fontSize: 22, lineHeight: 28 }}>
          Pedidos
        </ThemedText>
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <SeloAoVivo aoVivo={aoVivo} />
        </View>
        <BotaoIcone
          icone={buscando ? 'close' : 'search'}
          rotulo={buscando ? 'Fechar a busca' : 'Buscar pedido'}
          ativo={buscando}
          onPress={() => {
            setBusca('');
            setBuscando(!buscando);
          }}
        />
        <BotaoIcone icone="refresh" rotulo="Atualizar" carregando={atualizando} onPress={atualizar} />
      </View>
      {buscando ? (
        <Campo
          rotulo="Buscar neste dia"
          placeholder="Número, nome ou celular do cliente"
          value={busca}
          onChangeText={setBusca}
          autoCorrect={false}
          autoFocus
        />
      ) : null}
      <FiltroDia dia={diaFiltrado ?? hoje} hoje={hoje} aoEscolher={escolherDia} />
      {diaFiltrado ? (
        <Botao titulo="Voltar para hoje" variante="secundario" onPress={() => escolherDia(hoje)} />
      ) : null}
      <FaixaFiltro
        rotulo="Situação"
        opcoes={SITUACOES.map((s) => ({ valor: s.valor, rotulo: lista ? `${s.rotulo} ${contagem[s.valor]}` : s.rotulo }))}
        valor={situacao}
        aoEscolher={setSituacao}
      />
      <FaixaFiltro rotulo="Tipo de pedido" opcoes={modos} valor={modo} aoEscolher={setModo} />
      <AtivarAvisos texto="Ative os avisos para ouvir um alerta e ver uma notificação a cada pedido novo, mesmo em outra aba." />
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}

      {atrasados > 0 ? (
        <ThemedText type="smallBold" style={{ color: tema.danger }}>
          {atrasados === 1
            ? '⚠ 1 pedido de dia anterior ainda não terminou.'
            : `⚠ ${atrasados} pedidos de dias anteriores ainda não terminaram.`}
        </ThemedText>
      ) : null}

      {lista && visiveis.length === 0 ? (
        <View style={[estilos.vazio, { borderColor: tema.border }]}>
          <ThemedText themeColor="textSecondary" style={{ textAlign: 'center' }}>
            {SITUACOES.find((s) => s.valor === situacao)!.vazio}
            {filtrando ? ' com esses filtros.' : diaFiltrado ? ' neste dia.' : ' hoje.'}
          </ThemedText>
          {filtrando && base.length > 0 ? (
            <Botao
              titulo={`Ver em todas as situações (${base.length})`}
              variante="secundario"
              onPress={() => setSituacao('todos')}
            />
          ) : null}
        </View>
      ) : null}
      {visiveis.map((p, i) => {
        const e = etapaDoPedido(p);
        const novaEtapa = i === 0 || etapaDoPedido(visiveis[i - 1]) !== e;
        return (
          <View key={p.id} style={{ gap: Spacing.two }}>
            {novaEtapa ? (
              <ThemedText type="smallBold" themeColor="textSecondary" style={{ marginTop: Spacing.two }}>
                {ROTULO_ETAPA[e]} · {visiveis.filter((q) => etapaDoPedido(q) === e).length}
              </ThemedText>
            ) : null}
            <CartaoPedido
              pedido={p}
              entregadores={entregadores}
              garcons={garcons}
              podeExcluir={podeExcluir}
              loja={loja}
              agora={agora}
              atrasadoDe={atrasado(p) ? diaDe(p.criadoEm) : null}
              hoje={hoje}
              token={token!}
              aoMudar={carregar}
            />
          </View>
        );
      })}
    </Tela>
  );
}

const MOTIVOS_CANCELAR = ['Cliente desistiu', 'Faltou ingrediente', 'Endereço fora da área', 'Cozinha lotada'];
const MOTIVOS_EXCLUIR = ['Pedido repetido', 'Pedido de teste', 'Lançado errado'];

const statusFinal = (s: StatusPedido) => STATUS_FINAIS.includes(s);

/** Status que a cozinha marca: o painel mostra há quanto tempo o pedido está em cada um. */
const NA_COZINHA: StatusPedido[] = ['aceito', 'em_preparo', 'pronto'];
/** Enquanto o delivery está no restaurante, dá para escolher o entregador; ele é avisado quando ficar pronto. */
const ESCOLHE_ENTREGADOR: StatusPedido[] = ['recebido', ...NA_COZINHA];
const haQuanto = (minutos: number) => (minutos < 1 ? 'agora' : `há ${duracao(minutos)}`);

function CartaoPedido({
  pedido,
  entregadores,
  garcons,
  podeExcluir,
  loja,
  agora,
  atrasadoDe,
  hoje,
  token,
  aoMudar,
}: {
  pedido: Pedido;
  entregadores: Entregador[];
  garcons: Funcionario[];
  /** O dono e quem ele liberou em "Excluir pedidos" veem o botão Excluir. */
  podeExcluir: boolean;
  /** Nome da loja, no topo da comanda impressa. */
  loja: string | null;
  agora: number;
  /** Dia em que foi feito, quando é de um dia anterior e ainda não terminou. */
  atrasadoDe: string | null;
  hoje: string;
  token: string;
  aoMudar: () => void;
}) {
  const tema = useTheme();
  const { usuario } = useSessao();
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** Confirmação aberta no cartão, perguntando o motivo. */
  const [confirmando, setConfirmando] = useState<'recusado' | 'cancelado' | 'excluir' | null>(null);
  const passo = proximo(pedido);
  // Quem está com o horário bloqueado não pode ser escolhido agora; o já escolhido continua à mostra.
  const bloqueados = entregadores.filter((e) => e.bloqueadoAte);
  const disponiveis = entregadores.filter((e) => !e.bloqueadoAte || e.id === pedido.entregador?.id);
  const podeRecusar = pedido.status === 'pago' || pedido.status === 'recebido';
  /** Pedido pago e já entregue (ou servido na mesa) não pode ser excluído. */
  // A venda do balcão ainda pode, enquanto o caixa não recebeu (ex.: item lançado errado).
  const jaEntregue =
    (pedido.status === 'entregue' || pedido.status === 'servido') &&
    !(pedido.modo === 'balcao' && pedido.comanda?.situacao === 'aberta');
  // Depois de ir para a cozinha, o pedido ainda pode ser cancelado até ficar pronto (o pago pelo app é estornado).
  const podeCancelar = pedido.status === 'aceito' || pedido.status === 'em_preparo';
  const pagoPeloApp = !pagaNoLocal(pedido.modo) && !pagaNaEntrega(pedido.formaPagamento);

  async function mudar(status: StatusPedido, extras: Record<string, string> = {}) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/pedidos/${pedido.id}/status`, {
        metodo: 'POST',
        token,
        corpo: { status, ...extras },
      });
      setConfirmando(null);
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  async function excluir(motivo: string) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/pedidos/${pedido.id}`, { metodo: 'DELETE', token, corpo: { motivo } });
      setConfirmando(null);
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  function perguntar(o: 'recusado' | 'cancelado' | 'excluir') {
    setErro(null);
    setConfirmando(o);
  }

  async function trocarEntregador(entregadorId: string) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/pedidos/${pedido.id}/entregador`, {
        metodo: 'POST',
        token,
        corpo: { entregadorId: entregadorId || null },
      });
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  async function trocarGarcom(garcomId: string) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/pedidos/${pedido.id}/garcom`, {
        metodo: 'POST',
        token,
        corpo: { garcomId: garcomId || null },
      });
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao destaque={!!atrasadoDe}>
      {atrasadoDe ? (
        <ThemedText type="smallBold" style={{ color: tema.danger }}>
          ⚠ Pedido de {atrasadoDe === somarDias(hoje, -1) ? 'ontem' : diaCurto(atrasadoDe)}, ainda não terminou
        </ThemedText>
      ) : null}
      <View style={estilos.topo}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {pedido.comanda ? `Comanda ${pedido.comanda.numero} · ` : ''}#{pedido.numero} ·{' '}
          {pedido.modo === 'mesa'
            ? `Mesa${pedido.mesaNumero ? ` ${pedido.mesaNumero}` : ''}${pedido.nomeCliente ? ` (${pedido.nomeCliente})` : ''}`
            : pedido.modo === 'retirada'
              ? 'Retirar na loja'
              : pedido.modo === 'balcao'
                ? 'Balcão'
                : 'Entrega'}
        </ThemedText>
        <ThemedText type="small" style={{ color: tema.primary }}>
          {ROTULO_STATUS[pedido.status]}
          {NA_COZINHA.includes(pedido.status) && pedido.statusDesde
            ? ` · ${haQuanto(minutosDesde(pedido.statusDesde, agora))}`
            : ''}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {quando(pedido.criadoEm)} · {formatarPreco(pedido.totalCentavos)}
      </ThemedText>
      {pedido.itens.map((i, n) => (
        <ThemedText key={n} type="small">
          {i.quantidade}× {i.nome}
          {i.adicionais ? ` (${i.adicionais})` : ''}
          {i.brinde ? ' · BRINDE fidelidade' : ''}
        </ThemedText>
      ))}
      {pedido.observacao ? <ThemedText type="small">Obs.: {pedido.observacao}</ThemedText> : null}
      {pedido.avaliacaoNota !== null && pedido.avaliacaoNota !== undefined ? (
        <ThemedText type="small" style={{ fontWeight: 700 }}>
          Avaliação do cliente: {pedido.avaliacaoNota}/10
          {pedido.avaliacaoObservacao ? ` · “${pedido.avaliacaoObservacao}”` : ''}
        </ThemedText>
      ) : null}
      {resumoPagamento(pedido) ? (
        <ThemedText type="small" style={pagaNaEntrega(pedido.formaPagamento) ? { fontWeight: 700 } : undefined}>
          {resumoPagamento(pedido)}
        </ThemedText>
      ) : null}
      {pedido.modo === 'mesa' && !statusFinal(pedido.status) ? (
        <ThemedText type="small" style={{ fontWeight: 700 }}>
          A pagar na mesa (no caixa ou com o garçom)
        </ThemedText>
      ) : null}
      {pedido.modo === 'balcao' && pedido.comanda?.situacao === 'aberta' ? (
        <ThemedText type="small" style={{ fontWeight: 700 }}>
          A pagar no caixa
        </ThemedText>
      ) : null}
      {pedido.modo !== 'mesa' && pedido.nomeCliente ? (
        <ThemedText type="small">
          Cliente: {pedido.nomeCliente}
          {pedido.telefoneCliente ? ` · ${mascaraCelular(pedido.telefoneCliente.replace('+55', ''))}` : ''}
        </ThemedText>
      ) : null}
      {pedido.enderecoEntrega ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="small" themeColor="textSecondary">
            Entregar em: {pedido.enderecoEntrega}
            {pedido.complementoEntrega ? ` · ${pedido.complementoEntrega}` : ''}
          </ThemedText>
          {pedido.latitudeEntrega != null ? (
            <ThemedText type="small" style={{ color: tema.success }}>
              ✓ Local marcado no mapa pelo cliente
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      <Botao
        titulo="Imprimir comanda"
        variante="secundario"
        onPress={() => setErro(imprimirComanda(pedido, loja, usuario?.nome))}
      />

      {pedido.modo !== 'mesa' && pedido.telefoneCliente ? (
        <Botao titulo="Ligar para o cliente" variante="secundario" onPress={() => ligar(pedido.telefoneCliente!)} />
      ) : null}

      {pedido.modo === 'mesa' && garcons.length > 0 ? (
        <View style={{ gap: Spacing.one }}>
          <ThemedText type="small" themeColor="textSecondary">
            Garçom
          </ThemedText>
          <Pilulas
            opcoes={[{ valor: '', rotulo: 'Nenhum' }, ...garcons.map((g) => ({ valor: g.id, rotulo: g.nome }))]}
            valor={pedido.garcom?.id ?? ''}
            desativado={ocupado}
            aoEscolher={trocarGarcom}
          />
        </View>
      ) : null}

      {passo ? <Botao titulo={passo.titulo} carregando={ocupado} onPress={() => mudar(passo.status)} /> : null}
      {pedido.status === 'aceito' || pedido.status === 'em_preparo' ? (
        <ThemedText type="small" themeColor="textSecondary">
          Na cozinha: só a cozinha começa o preparo e marca como pronto, pelo painel da cozinha.
        </ThemedText>
      ) : null}

      {pedido.modo === 'delivery' && ESCOLHE_ENTREGADOR.includes(pedido.status) ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="smallBold">Quem vai entregar?</ThemedText>
          {entregadores.length === 0 ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Cadastre seus entregadores em Profissionais, com a função Entregador, para despachar pedidos.
              </ThemedText>
              <Botao
                titulo="Cadastrar entregador"
                variante="secundario"
                onPress={() => router.push('/restaurante/funcionarios')}
              />
            </>
          ) : (
            <>
              <Pilulas
                opcoes={[{ valor: '', rotulo: 'Nenhum' }, ...disponiveis.map((e) => ({ valor: e.id, rotulo: e.nome }))]}
                valor={pedido.entregador?.id ?? ''}
                desativado={ocupado}
                aoEscolher={trocarEntregador}
              />
              <ThemedText type="small" themeColor="textSecondary">
                {pedido.entregador
                  ? pedido.status === 'pronto'
                    ? `${pedido.entregador.nome} foi avisado que o pedido está pronto para buscar. Ele marca "Saiu para entrega" no app dele.`
                    : `${pedido.entregador.nome} recebe um aviso no celular quando o pedido ficar pronto.`
                  : 'Escolha já: o entregador recebe um aviso no celular quando o pedido ficar pronto.'}
              </ThemedText>
              {bloqueados.length ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Com o horário bloqueado: {bloqueados.map((e) => `${e.nome} (até ${quando(e.bloqueadoAte!)})`).join(', ')}.
                </ThemedText>
              ) : null}
            </>
          )}
        </View>
      ) : null}

      {pedido.status === 'em_rota' ? (
        <View style={{ gap: Spacing.two }}>
          {pedido.entregador ? (
            <ThemedText type="small">
              Com {pedido.entregador.nome}
              {pedido.entregador.modeloMoto
                ? ` (${[pedido.entregador.marcaMoto, pedido.entregador.modeloMoto].filter(Boolean).join(' ')})`
                : ''}
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">
            O entregador confirma a entrega no app dele. Se acontecer alguma coisa com o entregador, confirme por aqui
            com o código de 4 números que o cliente recebeu.
          </ThemedText>
          <Campo
            rotulo="Código de entrega"
            keyboardType="number-pad"
            maxLength={4}
            value={codigo}
            onChangeText={(t) => setCodigo(t.replace(/\D/g, ''))}
          />
          <Botao
            titulo="Confirmar entrega"
            carregando={ocupado}
            desativado={codigo.length !== 4}
            onPress={() => mudar('entregue', { codigoEntrega: codigo })}
          />
        </View>
      ) : null}

      {pedido.motivoCancelamento ? (
        <ThemedText type="small" style={{ color: tema.danger }}>
          Motivo: {pedido.motivoCancelamento}
        </ThemedText>
      ) : null}

      {confirmando === 'recusado' || confirmando === 'cancelado' ? (
        <PedirMotivo
          key={confirmando}
          pergunta={`${confirmando === 'recusado' ? 'Recusar' : 'Cancelar'} o pedido #${pedido.numero}? ${
            pagoPeloApp
              ? 'O cliente recebe o estorno do valor pago pelo app e é avisado.'
              : pagaNoLocal(pedido.modo)
                ? 'O pedido sai da cozinha.'
                : 'O cliente é avisado.'
          }`}
          sugestoes={MOTIVOS_CANCELAR}
          confirmar={confirmando === 'recusado' ? 'Sim, recusar' : 'Sim, cancelar'}
          ocupado={ocupado}
          aoConfirmar={(motivo) => mudar(confirmando, { motivo })}
          aoVoltar={() => setConfirmando(null)}
        />
      ) : confirmando === 'excluir' ? (
        <PedirMotivo
          key="excluir"
          pergunta={`Excluir ${pedido.comanda ? `a Comanda ${pedido.comanda.numero} · ` : 'o pedido '}#${pedido.numero}? O pedido e a comanda serão apagados de vez, inclusive do caixa e dos relatórios, e não dá para desfazer. Fica só um resumo em Cancelados e excluídos.`}
          sugestoes={MOTIVOS_EXCLUIR}
          confirmar="Sim, excluir"
          ocupado={ocupado}
          aoConfirmar={excluir}
          aoVoltar={() => setConfirmando(null)}
        />
      ) : (
        <>
          {podeRecusar ? (
            <Botao
              titulo="Recusar"
              variante="secundario"
              desativado={ocupado}
              onPress={() => perguntar('recusado')}
            />
          ) : null}
          {podeCancelar ? (
            <Botao
              titulo="Cancelar pedido"
              variante="secundario"
              desativado={ocupado}
              onPress={() => perguntar('cancelado')}
            />
          ) : null}
          {podeExcluir && !jaEntregue ? (
            <Botao
              titulo="Excluir pedido"
              variante="secundario"
              desativado={ocupado}
              onPress={() => perguntar('excluir')}
            />
          ) : null}
        </>
      )}
      <Erro mensagem={erro} />
    </Cartao>
  );
}

const estilos = StyleSheet.create({
  topo: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  vazio: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, padding: Spacing.four, gap: Spacing.three },
});
