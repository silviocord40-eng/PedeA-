import { formatarDistancia, formatarPreco } from '@/lib/formatar';

/** Endereço da API. Em desenvolvimento no celular, use o IP do computador (ex.: http://192.168.0.10:3000). */
const URL_CONFIGURADA = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
/** "/api" quer dizer: a API está no mesmo endereço do app (publicação num serviço só). */
export const API_URL = URL_CONFIGURADA.startsWith('/')
  ? URL_CONFIGURADA
  : URL_CONFIGURADA.includes('://')
    ? URL_CONFIGURADA
    : `https://${URL_CONFIGURADA}`;

/** Fotos enviadas pelo app ficam na API (/imagens/<id>); links https ficam como estão. */
export function urlDaImagem(url: string): string {
  return url.startsWith('/imagens/') ? `${API_URL}${url}` : url;
}

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroApi';
  }
}

interface Opcoes {
  metodo?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  corpo?: unknown;
  token?: string | null;
}

export async function api<T>(caminho: string, { metodo = 'GET', corpo, token }: Opcoes = {}): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      method: metodo,
      headers: {
        ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique sua internet.');
  }

  const dados = resposta.status === 204 ? null : await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const mensagem = typeof dados?.message === 'string' ? dados.message : 'Algo deu errado. Tente de novo.';
    throw new ErroApi(resposta.status, mensagem);
  }
  return dados as T;
}

export type Papel = 'cliente' | 'restaurante' | 'entregador' | 'admin' | 'funcionario' | 'gestor';

export interface Usuario {
  id: string;
  nome: string;
  telefone: string;
  papel: Papel;
  /** false em contas antigas, criadas só com o código por SMS. */
  temSenha?: boolean;
  /** Já tem CPF salvo (o número não vem). */
  temCpf?: boolean;
  /** Cadastro do cliente: último endereço de entrega e o ponto no mapa. */
  endereco?: string | null;
  complemento?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Entrou só com o celular: nome e endereço salvos vêm mascarados (ex.: "R. Sete de Setembro, 1**"). */
  mascarado?: boolean;
}

/** Cliente do restaurante (tela Clientes do painel). */
export interface ClienteDaLoja {
  id: string;
  nome: string;
  telefone: string;
  endereco: string | null;
  complemento: string | null;
  latitude: number | null;
  longitude: number | null;
  pedidos: number;
  gastoCentavos: number;
  ultimoPedidoEm: string;
  primeiroPedidoEm: string;
}

/** Período de atendimento. dia: 0 = domingo ... 6 = sábado. */
export interface Horario {
  dia: number;
  abre: string;
  fecha: string;
}

export const DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** "Seg a Sex: 11:00–15:00 e 18:00–23:00" agrupando dias seguidos com o mesmo horário. */
export function resumoHorarios(horarios: Horario[]): string[] {
  const porDia = DIAS_SEMANA.map((_, d) =>
    horarios
      .filter((h) => h.dia === d)
      .map((h) => `${h.abre}–${h.fecha}`)
      .join(' e '),
  );
  const ordem = [1, 2, 3, 4, 5, 6, 0];
  const linhas: string[] = [];
  let i = 0;
  while (i < ordem.length) {
    const texto = porDia[ordem[i]!];
    let j = i;
    while (j + 1 < ordem.length && porDia[ordem[j + 1]!] === texto) j++;
    if (texto) {
      const curto = (d: number) => DIAS_SEMANA[d]!.slice(0, 3);
      const dias = i === j ? DIAS_SEMANA[ordem[i]!] : `${curto(ordem[i]!)} a ${curto(ordem[j]!)}`;
      linhas.push(`${dias}: ${texto}`);
    }
    i = j + 1;
  }
  return linhas;
}

export type FormaPagamento = 'pix' | 'cartao' | 'pix_entrega' | 'credito_entrega' | 'debito' | 'dinheiro';
export const pagaNaEntrega = (f: FormaPagamento | null | undefined) =>
  f === 'pix_entrega' || f === 'credito_entrega' || f === 'debito' || f === 'dinheiro';
/** Nome curto da forma de pagamento, como o cliente escolheu. */
export const NOME_FORMA_PAGAMENTO: Record<FormaPagamento, string> = {
  pix: 'Pix pelo app',
  cartao: 'Cartão de crédito pelo app',
  pix_entrega: 'Pix',
  credito_entrega: 'Cartão de crédito',
  debito: 'Cartão de débito',
  dinheiro: 'Dinheiro',
};

/** Como o restaurante e o entregador recebem o pagamento do pedido. */
export function resumoPagamento(p: {
  formaPagamento: FormaPagamento | null;
  totalCentavos: number;
  trocoParaCentavos?: number | null;
  modo: string;
}): string | null {
  const onde = p.modo === 'retirada' ? 'na retirada' : 'na entrega';
  switch (p.formaPagamento) {
    case 'pix':
      return 'Pago pelo app (Pix)';
    case 'cartao':
      return 'Pago pelo app (cartão de crédito)';
    case 'debito':
      return `Cobrar ${formatarPrecoSimples(p.totalCentavos)} no cartão de débito ${onde} (levar maquininha)`;
    case 'credito_entrega':
      return `Cobrar ${formatarPrecoSimples(p.totalCentavos)} no cartão de crédito ${onde} (levar maquininha)`;
    case 'pix_entrega':
      return `Receber ${formatarPrecoSimples(p.totalCentavos)} por Pix ${onde}`;
    case 'dinheiro':
      return p.trocoParaCentavos
        ? `Receber ${formatarPrecoSimples(p.totalCentavos)} em dinheiro ${onde} · troco para ${formatarPrecoSimples(p.trocoParaCentavos)} (levar ${formatarPrecoSimples(p.trocoParaCentavos - p.totalCentavos)})`
        : `Receber ${formatarPrecoSimples(p.totalCentavos)} em dinheiro ${onde} · sem troco`;
    default:
      return null;
  }
}

const formatarPrecoSimples = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export type StatusAssinatura = 'aguardando_aprovacao' | 'teste' | 'ativa' | 'carencia' | 'bloqueada';

export interface MeuRestaurante {
  id: string;
  nome: string;
  cnpj: string;
  telefone: string;
  enderecoTexto: string;
  cidade: string;
  uf: string;
  situacao: 'pendente' | 'aprovado' | 'recusado';
  aberto: boolean;
  aceitaDelivery: boolean;
  /** Taxa fixa ou, cobrando por distância, a taxa base que cobre `distanciaInclusaMetros`. */
  taxaEntregaCentavos: number;
  /** null = taxa fixa. */
  taxaPorKmCentavos: number | null;
  distanciaInclusaMetros: number;
  raioEntregaMetros: number | null;
  /** Pedidos a partir deste valor não pagam entrega. null = sem entrega grátis. */
  entregaGratisAcimaCentavos: number | null;
  /** Ponto da loja no mapa, de onde a distância é medida. */
  latitude: number | null;
  longitude: number | null;
  logoUrl: string | null;
  fotoUrl: string | null;
  /** O restaurante paga comissão aos garçons nos pedidos de mesa. */
  comissaoGarcons: boolean;
  /** Mesas distribuídas: o dono escolhe as mesas de cada garçom, e só ele é avisado dos pedidos delas. */
  distribuirMesas: boolean;
  /** Mesas e delivery. false = as mesas saem do painel. */
  atendeMesas: boolean;
  /** Balcão e delivery: a equipe lança a venda de quem pede na loja. Sem mesas nem balcão, é somente delivery. */
  atendeBalcao: boolean;
  /** Mesas: "digital" = o cliente pede pelo QR Code; "manual" = o garçom anota e lança o pedido. */
  cardapioMesa: CardapioMesa;
  /** Formas de pagamento que o dono marcou. Sem nenhuma, a loja não recebe pedidos de entrega e retirada. */
  recebeOnline: boolean;
  recebeNaEntrega: boolean;
  /** "Com fiscal": a loja emite nota fiscal pelo PedeAí. */
  emiteNota: boolean;
  slug: string;
  aceitaRetirada: boolean;
  tempoEntregaMin: number;
  tempoEntregaMax: number;
  tempoRetiradaMin: number;
  tempoRetiradaMax: number;
  descricao: string | null;
  /** WhatsApp da loja (+55...), usado no botão fixo de WhatsApp do cardápio. */
  whatsapp: string | null;
  horarios: Horario[];
  /** O que cada função pode acessar no painel. */
  permissoesCargos: Record<Cargo, Area[]>;
  /** Funções criadas pelo dono, com o nome e os acessos de cada uma. */
  funcoes: FuncaoCriada[];
  /** Quem está usando o painel: o dono ou um profissional, e o que pode acessar. */
  acesso: {
    dono: boolean;
    /** Cadastro do profissional na equipe (null para o dono): com ele a tela Mesas acha as mesas do garçom. */
    funcionarioId: string | null;
    cargo: Cargo | null;
    nome: string | null;
    areas: Area[];
  };
  assinatura: {
    status: StatusAssinatura;
    precoMensal: string;
    fimDoTeste?: string;
    diasRestantesDeTeste?: number;
  };
}

export interface Adicional {
  id: string;
  nome: string;
  precoCentavos: number;
}

export interface GrupoAdicionais {
  id: string;
  nome: string;
  minimo: number;
  maximo: number;
  adicionais: Adicional[];
}

export interface ItemCardapio {
  id: string;
  nome: string;
  descricao: string | null;
  precoCentavos: number;
  custoCentavos?: number | null;
  categoriaId: string | null;
  fotoUrl: string | null;
  /** Minutos, opcional. */
  tempoPreparoMin: number | null;
  /** Programa de fidelidade: a cada N unidades compradas, 1 grátis. null = fora do programa. */
  fidelidadeMeta?: number | null;
  /** Só no painel: unidades em estoque (null = sem controle) e a partir de quanto avisar para repor. */
  estoque?: number | null;
  estoqueMinimo?: number | null;
  /** Só no painel: códigos de imposto próprios do produto (null = o padrão da loja). */
  ncm?: string | null;
  cfop?: string | null;
  csosn?: string | null;
  cest?: string | null;
  origem?: string | null;
  disponivel: boolean;
  grupos: GrupoAdicionais[];
}

/** Quanto o cliente já comprou de um produto do programa de fidelidade (GET /lojas/:id/fidelidade). */
export interface SaldoFidelidade {
  itemId: string;
  nome: string;
  fotoUrl: string | null;
  /** Unidades a comprar para ganhar 1 grátis. */
  meta: number;
  /** Já compradas rumo ao próximo brinde. */
  progresso: number;
  faltam: number;
  /** Brindes ganhos e ainda não usados: entram sozinhos no próximo pedido. */
  disponiveis: number;
  /** Unidades em pedidos feitos e ainda não entregues: passam a contar quando o pedido chega. */
  aCaminho: number;
}

/** "Minha fidelidade" do cliente: os programas de cada loja em que ele participa (GET /fidelidade). */
export interface FidelidadeDaLoja {
  restauranteId: string;
  restaurante: string;
  slug: string | null;
  logoUrl: string | null;
  produtos: SaldoFidelidade[];
}

/** Painel: cada produto do programa (GET /restaurantes/meu/fidelidade). */
export interface ResumoFidelidade {
  itemId: string;
  nome: string;
  fotoUrl: string | null;
  meta: number;
  /** Clientes que já compraram o produto. */
  clientes: number;
  brindesAUsar: number;
  brindesUsados: number;
}

export interface Categoria {
  id: string;
  nome: string;
  ordem: number;
  /** Desativada: some do cardápio do cliente com todos os itens. */
  ativa: boolean;
  itens: ItemCardapio[];
}

export interface Cardapio {
  categorias: Categoria[];
  semCategoria: ItemCardapio[];
}

export interface Loja {
  id: string;
  nome: string;
  endereco: string;
  cidade?: string;
  uf?: string;
  logoUrl: string | null;
  fotoUrl: string | null;
  aberto: boolean;
  aceitaDelivery: boolean;
  taxaEntregaCentavos: number;
  /** Cobrança por distância: a taxa acima cobre os primeiros `inclusaMetros`. null = taxa fixa. */
  taxaPorDistancia?: { porKmCentavos: number; inclusaMetros: number } | null;
  raioEntregaMetros?: number | null;
  /** Pedidos a partir deste valor (produtos, já com brindes) não pagam entrega. */
  entregaGratisAcimaCentavos?: number | null;
  /** Link de pedidos: /r/<slug>. */
  slug: string;
  aceitaRetirada: boolean;
  /** false = a loja não atende nas mesas: o QR Code da mesa não recebe pedidos. */
  atendeMesas?: boolean;
  /** Mesas: "digital" = o cliente pede pelo QR Code; "manual" = o garçom anota e lança o pedido. */
  cardapioMesa?: CardapioMesa;
  tempoEntrega: { min: number; max: number };
  tempoRetirada: { min: number; max: number };
  descricao: string | null;
  /** WhatsApp da loja; null = o botão fixo fala com a equipe do PedeAí. */
  whatsapp?: string | null;
  /** Botão "Falar com o restaurante": WhatsApp da loja ou, sem ele, o celular do cadastro. */
  contatoWhatsapp?: string | null;
  horarios: Horario[];
  /** Pix e cartão pelo app: só lojas com conta de recebimento (o dinheiro vai direto para elas). */
  pagamentoOnline?: boolean;
  /** A loja aceita pagar na entrega ou na retirada. */
  pagamentoNaEntrega?: boolean;
  /** Pelo app, o cliente escolhe Pix ou cartão na página de pagamento, e não no carrinho. */
  formaNaPagina?: boolean;
  /** A loja emite nota fiscal: na entrega, ela precisa do CPF do cliente. */
  emiteNota?: boolean;
}

/** "40–60 min" */
export function faixaDeTempo(t: { min: number; max: number }) {
  return t.min === t.max ? `${t.min} min` : `${t.min}–${t.max} min`;
}

export interface CardapioPublico extends Cardapio {
  restaurante: Loja;
}

export type StatusPedido =
  | 'aguardando_pagamento'
  | 'pago'
  | 'recebido'
  | 'aceito'
  | 'recusado'
  | 'em_preparo'
  | 'pronto'
  | 'em_rota'
  | 'entregue'
  | 'servido'
  | 'cancelado';

/** "balcao": venda lançada pela equipe para quem pede na loja, sem mesa. */
export type ModoPedido = 'delivery' | 'retirada' | 'mesa' | 'balcao';
/** Mesa e balcão: paga-se no caixa ou na maquininha, nunca pelo app. */
export const pagaNoLocal = (modo: ModoPedido) => modo === 'mesa' || modo === 'balcao';

export interface Pedido {
  id: string;
  numero: string;
  restauranteId: string;
  restaurante?: string;
  /** WhatsApp da loja, no pedido do cliente: botão "Falar com o restaurante". */
  whatsappRestaurante?: string | null;
  modo: ModoPedido;
  status: StatusPedido;
  enderecoEntrega: string | null;
  formaPagamento: FormaPagamento | null;
  /** Dinheiro: valor da nota com que o cliente vai pagar. */
  trocoParaCentavos?: number | null;
  nomeCliente: string | null;
  /** Delivery: celular do cliente, complemento e o ponto exato no mapa. */
  telefoneCliente?: string | null;
  complementoEntrega?: string | null;
  latitudeEntrega?: number | null;
  longitudeEntrega?: number | null;
  subtotalCentavos: number;
  taxaEntregaCentavos: number;
  /** Distância da entrega, quando a loja cobra por distância. */
  distanciaEntregaMetros?: number | null;
  totalCentavos: number;
  observacao: string | null;
  /** Avaliação do cliente depois que o pedido chega: nota de 0 a 10 e observação opcional. */
  avaliacaoNota?: number | null;
  avaliacaoObservacao?: string | null;
  avaliadoEm?: string | null;
  criadoEm: string;
  codigoEntrega?: string;
  /** Pedido de antes de uma sessão só com o celular: vem com os dados pessoais escondidos. */
  mascarado?: boolean;
  /** Nota fiscal do pedido, para o cliente. */
  nota?: { url: string; teste: boolean } | null;
  entregador?: Entregador | null;
  /** Garçom que atendeu (pedidos de mesa). */
  garcom?: { id: string; nome: string } | null;
  /** Painel do restaurante: número da mesa (pedidos de mesa) e desde quando o pedido está no status atual. */
  mesaNumero?: string | null;
  statusDesde?: string;
  /** Painel do restaurante: por que o pedido foi recusado ou cancelado. */
  motivoCancelamento?: string | null;
  /** Comanda do pedido para o caixa (só no painel do restaurante). */
  comanda?: { id: string; numero: number; situacao: SituacaoComanda } | null;
  itens: {
    /** Produto do cardápio (vazio se o dono já excluiu o produto). */
    itemId?: string | null;
    nome: string;
    quantidade: number;
    precoUnitarioCentavos: number;
    adicionais: string | null;
    observacao: string | null;
    /** Brinde do programa de fidelidade (sai de graça; só os adicionais são cobrados). */
    brinde?: boolean;
  }[];
}

export interface Entregador {
  id: string;
  nome: string;
  telefone: string;
  marcaMoto: string | null;
  modeloMoto: string | null;
  fotoUrl: string | null;
  /** Com o horário bloqueado agora, até quando. Só vem na lista da equipe. */
  bloqueadoAte?: string | null;
  /** Só vem para o cliente com o pedido em rota. */
  localizacao?: { latitude: number; longitude: number; em: string } | null;
}

/** Pagamentos, em Minha loja: as formas ligadas e a conta do Mercado Pago que recebe o dinheiro dos pedidos do app. */
export interface Recebimento {
  ativo: boolean;
  /** false = pagamentos simulados (teste): Pix e cartão funcionam sem conta. */
  exigeConta: boolean;
  /** O PedeAí já pode conectar contas do Mercado Pago. */
  disponivel: boolean;
  conta: { nome: string | null; teste: boolean; precisaReconectar: boolean; conectadaEm: string } | null;
  /** Devoluções a clientes que o Mercado Pago ainda não concluiu. */
  estornosPendentes: { numero: string; valorCentavos: number; motivo: string | null }[];
  /** Como o cliente pode pagar hoje: pelo app, na entrega (ou retirada) ou os dois. */
  formas: { online: boolean; naEntrega: boolean };
}

/** Códigos de imposto da nota fiscal, passados pelo contador. */
export interface CodigosFiscais {
  ncm: string | null;
  cfop: string | null;
  csosn: string | null;
  cest: string | null;
  origem: string | null;
}

/** Nota fiscal, em Minha loja: com ou sem fiscal. */
export interface Fiscal {
  ativo: boolean;
  temChave: boolean;
  chaveRecusada: boolean;
  /** Notas de teste, sem valor fiscal. */
  teste: boolean;
  /** O PedeAí passou a emitir de verdade, e a chave salva ainda é de teste. */
  trocarChave: boolean;
  /** Vale para os produtos sem código próprio. */
  padrao: CodigosFiscais;
  /** Notas dos últimos 30 dias que não saíram ou não foram canceladas. */
  paraCorrigir: number;
}

/** Nota de uma comanda, na tela do caixa. */
export interface NotaFiscal {
  id: string;
  situacao: 'pendente' | 'autorizada' | 'rejeitada' | 'cancelada';
  teste: boolean;
  numero: string | null;
  url: string | null;
  mensagem: string | null;
  /** O pedido foi cancelado, mas a Sefaz não aceitou cancelar a nota. */
  naoCancelou: boolean;
  /** Números das comandas que estão nesta nota. */
  comandas: number[];
}

export interface Pagamento {
  id: string;
  forma: 'pix' | 'cartao';
  status: 'pendente' | 'paga' | 'falhou' | 'estornada' | 'em_analise' | 'estorno_pendente';
  valorCentavos: number;
  pixCopiaECola: string | null;
  urlPagamento: string | null;
  simulado: boolean;
}

export interface ContaMesa {
  id: string;
  abertaEm: string;
  /** O cliente pediu pelo QR Code para fechar a comanda, e como prefere pagar. */
  fechamentoPedidoEm: string | null;
  formaPreferida: FormaRecebimento | null;
  pedidos: Pedido[];
  /** Tudo o que a mesa consumiu, somado por item (sem os pedidos cancelados). */
  itens: { nome: string; adicionais: string | null; quantidade: number; precoUnitarioCentavos: number; totalCentavos: number }[];
  totalCentavos: number;
}

export interface Mesa {
  id: string;
  numero: string;
  link: string;
  qrCodePng: string;
  /** Garçom padrão: os pedidos da mesa contam para a comissão dele. */
  garcomId: string | null;
  /** Para o painel das mesas: livre, com pedido em andamento, ocupada ou pediu a conta. */
  situacao: SituacaoMesa;
  conta: ContaMesa | null;
}

export type CardapioMesa = 'digital' | 'manual';
export type SituacaoMesa = 'livre' | 'em_andamento' | 'ocupada' | 'pediu_conta';

export const ROTULO_SITUACAO_MESA: Record<SituacaoMesa, string> = {
  livre: 'Livre',
  em_andamento: 'Em andamento',
  ocupada: 'Ocupada',
  pediu_conta: 'Pediu a conta',
};

export const ROTULO_STATUS: Record<StatusPedido, string> = {
  aguardando_pagamento: 'Aguardando pagamento',
  pago: 'Pago, indo para a cozinha',
  recebido: 'Recebido',
  aceito: 'Na fila da cozinha',
  recusado: 'Recusado',
  em_preparo: 'Em preparo',
  pronto: 'Pronto',
  em_rota: 'Saiu para entrega',
  entregue: 'Entregue',
  servido: 'Servido',
  cancelado: 'Cancelado',
};

export const STATUS_FINAIS: StatusPedido[] = ['recusado', 'entregue', 'servido', 'cancelado'];

export type CategoriaDespesa =
  | 'aluguel'
  | 'folha'
  | 'agua'
  | 'luz'
  | 'gas'
  | 'internet'
  | 'impostos'
  | 'fornecedores'
  | 'manutencao'
  | 'marketing'
  | 'taxas'
  | 'outros';

export const ROTULO_DESPESA: Record<CategoriaDespesa, string> = {
  aluguel: 'Aluguel',
  folha: 'Folha de pagamento',
  agua: 'Água',
  luz: 'Luz',
  gas: 'Gás',
  internet: 'Internet e telefone',
  impostos: 'Impostos',
  fornecedores: 'Fornecedores e insumos',
  manutencao: 'Manutenção',
  marketing: 'Marketing',
  taxas: 'Taxas e maquininha',
  outros: 'Outros gastos',
};

export interface Despesa {
  id: string;
  descricao: string;
  categoria: CategoriaDespesa;
  valorCentavos: number;
  /** fixa: repete todo mês desde o mês de `data`; avulsa: só no dia `data`. */
  tipo: 'fixa' | 'avulsa';
  data: string;
  /** Fixa: último mês (AAAA-MM), ou null se não tem fim. */
  fimMes: string | null;
  /** Compra com nota: fornecedor e número da NF (o valor da NF é o valor da despesa). */
  fornecedorId: string | null;
  numeroNf: string | null;
  /** Salário lançado sozinho pelo cadastro do profissional: só muda em Profissionais. */
  salario?: boolean;
  fornecedor?: Fornecedor | null;
}

export interface Fornecedor {
  id: string;
  nome: string;
  /** Já formatado: 00.000.000/0000-00. */
  cnpj: string;
  telefone: string | null;
}

/** Avaliações dos clientes no período (GET /restaurantes/meu/avaliacoes). */
export interface Avaliacoes {
  periodo: { de: string; ate: string; modo: 'todos' | ModoPedido };
  resumo: {
    avaliacoes: number;
    media: number | null;
    promotores: number;
    neutros: number;
    detratores: number;
    nps: number | null;
    comComentario: number;
  };
  distribuicao: { nota: number; quantidade: number }[];
  porDia: { dia: string; avaliacoes: number; media: number | null }[];
  porModo: Partial<Record<ModoPedido, { avaliacoes: number; media: number | null }>>;
  ultimas: {
    pedidoId: string;
    numero: string;
    modo: ModoPedido;
    nota: number;
    observacao: string | null;
    cliente: string | null;
    totalCentavos: number;
    avaliadoEm: string;
  }[];
}

/** As comissões do garçom no período (tela Minhas comissões). */
export interface MinhasComissoes {
  periodo: { de: string; ate: string };
  /** O restaurante trabalha com comissão dos garçons. */
  ativa: boolean;
  nome: string | null;
  percentualAtual: number | null;
  resumo: { pedidos: number; vendasCentavos: number; totalCentavos: number };
  comissoes: {
    pedidoId: string;
    numero: string;
    criadoEm: string;
    mesa: string | null;
    vendasCentavos: number;
    percentual: number;
    comissaoCentavos: number;
  }[];
}

export interface Metricas {
  periodo: { de: string; ate: string; modo: 'todos' | ModoPedido };
  /** Lucro líquido do período. null quando filtrado por um tipo de pedido. */
  resultado: {
    faturamentoCentavos: number;
    custoProdutosCentavos: number;
    comissoesCentavos: number;
    lucroBrutoCentavos: number;
    despesasCentavos: number;
    despesasPorCategoria: { categoria: CategoriaDespesa; valorCentavos: number }[];
    /** Cada despesa fixa numa linha (rotulo = descrição); as avulsas somadas por categoria (rotulo null). */
    despesasDetalhadas?: {
      rotulo: string | null;
      categoria: CategoriaDespesa;
      tipo: 'fixa' | 'avulsa';
      valorCentavos: number;
    }[];
    despesasCadastradas: number;
    lucroLiquidoCentavos: number;
    margemLiquidaPercentual: number | null;
    itensSemCusto: number;
  } | null;
  resumo: {
    faturamentoCentavos: number;
    produtosCentavos: number;
    taxasEntregaCentavos: number;
    pedidos: number;
    ticketMedioCentavos: number;
    itensVendidos: number;
    cancelados: number;
    custoCentavos: number;
    lucroCentavos: number;
    faturamentoComCustoCentavos: number;
    itensSemCusto: number;
    maisPedido: { nome: string; quantidade: number } | null;
    maisRentavel: { nome: string; lucroCentavos: number } | null;
  };
  porDia: { dia: string; faturamentoCentavos: number; pedidos: number }[];
  porHora: { hora: number; faturamentoCentavos: number; pedidos: number }[];
  produtos: {
    itemId: string | null;
    nome: string;
    quantidade: number;
    pedidos: number;
    faturamentoCentavos: number;
    custoCentavos: number | null;
    lucroCentavos: number | null;
    margemPercentual: number | null;
  }[];
  porModo: Partial<Record<ModoPedido, { pedidos: number; faturamentoCentavos: number }>>;
  /** Faturamento de cada mesa (só pedidos de mesa), do maior para o menor. */
  porMesa: { mesaId: string | null; numero: string | null; pedidos: number; faturamentoCentavos: number }[];
  porPagamento: Partial<
    Record<FormaPagamento | 'no_local', { pedidos: number; faturamentoCentavos: number }>
  >;
  /** null quando o restaurante não trabalha com comissão. */
  comissoes: {
    garcons: { garcomId: string; nome: string; pedidos: number; vendasCentavos: number; comissaoCentavos: number }[];
    totalCentavos: number;
    semGarcom: { pedidos: number; vendasCentavos: number };
  } | null;
}

/** Partes do painel que o dono libera para cada função (mesma lista de @pedeai/shared). */
export type Area =
  | 'pedidos'
  | 'cozinha'
  | 'mesas'
  | 'caixa'
  | 'cardapio'
  | 'entregadores'
  | 'entregas'
  | 'clientes'
  | 'relatorios'
  | 'loja'
  | 'excluir';
export const ROTULO_AREA: Record<Area, string> = {
  pedidos: 'Acompanhar pedidos',
  cozinha: 'Painel da cozinha (começar o preparo e marcar como pronto)',
  mesas: 'Mesas (contas abertas, garçom e fazer pedido)',
  caixa: 'Caixa (fechar comandas)',
  cardapio: 'Cardápio',
  entregadores: 'Entregadores',
  entregas: 'Minhas entregas',
  clientes: 'Clientes',
  relatorios: 'Relatórios financeiros',
  loja: 'Minha loja (dados, horários, taxa de entrega, mesas e QR Code)',
  excluir: 'Excluir pedidos (apaga de vez, com o motivo)',
};
export const AREAS = Object.keys(ROTULO_AREA) as Area[];

export type Cargo =
  'garcom' | 'atendente' | 'caixa' | 'cozinheiro' | 'auxiliar_cozinha' | 'entregador' | 'gerente' | 'outro';

export const ROTULO_CARGO: Record<Cargo, string> = {
  garcom: 'Garçom',
  atendente: 'Atendente',
  caixa: 'Caixa',
  cozinheiro: 'Cozinheiro(a)',
  auxiliar_cozinha: 'Auxiliar de cozinha',
  entregador: 'Entregador',
  gerente: 'Gerente',
  outro: 'Outro',
};

export interface FuncaoCriada {
  id: string;
  nome: string;
  areas: Area[];
}

export interface Funcionario {
  id: string;
  nome: string;
  telefone: string | null;
  cargo: Cargo;
  cargoDescricao: string | null;
  /** Função criada pelo dono (cargo "outro" com o nome da função). */
  funcaoId?: string | null;
  funcaoDescricao: string | null;
  /** Acessos ao painel escolhidos só para esta pessoa; null = segue os da função. */
  areas?: Area[] | null;
  /** O que a pessoa acessa de fato no painel. */
  acessos?: Area[];
  endereco: string | null;
  /** Em %, só para garçom. */
  comissaoPercentual: number | null;
  /** Por mês; só vem para o dono. */
  salarioCentavos?: number | null;
  fotoUrl: string | null;
  /** Tem celular e senha para entrar no painel. */
  temAcesso?: boolean;
  /** Desabilitado: continua nos relatórios, mas não entra no painel nem é escolhido como garçom. */
  habilitado?: boolean;
  /** Só para entregador: o cadastro de entregador ligado, usado no extrato do que ele tem a receber. */
  entregadorId?: string | null;
  /** Só para entregador. */
  marcaMoto?: string | null;
  modeloMoto?: string | null;
  /** Com o horário bloqueado agora, até quando. null = disponível. */
  bloqueadoAte?: string | null;
  /** Bloqueios que ainda valem; só vêm para o dono. */
  bloqueios?: Bloqueio[];
}

/** Horário em que o profissional não está disponível: pontual (inicio e fim) ou toda semana (dia, de e ate). */
export interface Bloqueio {
  id: string;
  inicio: string | null;
  fim: string | null;
  /** 0 = domingo. */
  dia: number | null;
  /** HH:MM no horário de Brasília. De 00:00 a 00:00 é o dia todo. */
  de: string | null;
  ate: string | null;
  motivo: string | null;
}

export function nomeDoCargo(f: Pick<Funcionario, 'cargo' | 'cargoDescricao'>) {
  return f.cargo === 'outro' ? (f.cargoDescricao ?? 'Outro') : ROTULO_CARGO[f.cargo];
}

/** "R$ 5,00" ou "a partir de R$ 5,00 (+ R$ 1,50 por km depois de 2 km)". */
export function textoTaxaEntrega(
  loja: Pick<Loja, 'taxaEntregaCentavos' | 'taxaPorDistancia' | 'entregaGratisAcimaCentavos'>,
): string {
  const base = loja.taxaEntregaCentavos ? formatarPreco(loja.taxaEntregaCentavos) : 'grátis';
  const d = loja.taxaPorDistancia;
  const depois = d?.inclusaMetros ? ` depois de ${formatarDistancia(d.inclusaMetros)}` : '';
  const taxa = d ? `${base} + ${formatarPreco(d.porKmCentavos)} por km${depois}` : base;
  return loja.entregaGratisAcimaCentavos
    ? `${taxa} · grátis a partir de ${formatarPreco(loja.entregaGratisAcimaCentavos)}`
    : taxa;
}

/** Comandas: cada pedido que chega ganha uma, numerada por dia; o caixa fecha (mesmas regras de @pedeai/shared). */
export type SituacaoComanda = 'aberta' | 'fechada' | 'cancelada';
export type FormaRecebimento = 'dinheiro' | 'debito' | 'credito' | 'pix' | 'app';
export const ROTULO_FORMA_RECEBIMENTO: Record<FormaRecebimento, string> = {
  dinheiro: 'Dinheiro',
  debito: 'Débito',
  credito: 'Crédito',
  pix: 'Pix',
  app: 'Pago pelo app',
};

export interface Comanda {
  id: string;
  pedidoId: string;
  numero: number;
  dia: string;
  situacao: SituacaoComanda;
  valorCentavos: number;
  forma: FormaRecebimento | null;
  formaSugerida: FormaRecebimento | null;
  recebidoCentavos: number | null;
  trocoCentavos: number | null;
  abertaEm: string;
  fechadaEm: string | null;
  fechadaPorNome: string | null;
  /** Loja "Com fiscal": a nota desta venda. */
  nota?: NotaFiscal | null;
  /** Mesa: o cliente pediu pelo QR Code para fechar a comanda. */
  fechamentoPedidoEm: string | null;
  pedido: {
    id: string;
    numero: string;
    modo: Pedido['modo'];
    status: StatusPedido;
    nomeCliente: string | null;
    telefoneCliente: string | null;
    mesa: string | null;
    garcom: string | null;
    formaPagamento: FormaPagamento | null;
    trocoParaCentavos: number | null;
    subtotalCentavos: number;
    taxaEntregaCentavos: number;
    totalCentavos: number;
    observacao: string | null;
    criadoEm: string;
    itens: Pedido['itens'];
  };
}

export interface Caixa {
  dia: string;
  /** A loja emite nota fiscal. */
  emiteNota?: boolean;
  comandas: Comanda[];
  resumo: {
    abertas: { quantidade: number; totalCentavos: number };
    fechadas: { quantidade: number; totalCentavos: number };
    canceladas: number;
    porForma: Partial<Record<FormaRecebimento | 'nao_informada', { quantidade: number; totalCentavos: number }>>;
    trocoCentavos: number;
  };
}

export type FormaConferida = 'dinheiro' | 'debito' | 'credito' | 'pix';
export const FORMAS_CONFERIDAS: FormaConferida[] = ['dinheiro', 'debito', 'credito', 'pix'];

/** Caixa (turno): aberto com o fundo de troco e fechado com a contagem. */
export interface CaixaTurno {
  id: string;
  valorInicialCentavos: number;
  abertoEm: string;
  abertoPorNome: string | null;
  fechadoEm: string | null;
  fechadoPorNome: string | null;
  observacao: string | null;
  esperado: {
    dinheiro: number;
    debito: number;
    credito: number;
    pix: number;
    app: number;
    naoInformada: number;
    vendasCentavos: number;
    trocoCentavos: number;
    comandas: number;
  } | null;
  contado: Partial<Record<FormaConferida, number | null>> | null;
  diferenca: { porForma: Record<FormaConferida, number | null>; totalCentavos: number } | null;
}

export interface SituacaoCaixa {
  /** Nome da loja, para o cabeçalho do fechamento impresso. */
  restauranteNome?: string | null;
  aberto: CaixaTurno | null;
  temComandasAbertas: boolean;
  fechamentos: CaixaTurno[];
}

/** Arquivo da documentação do restaurante (só o dono vê). */
export interface Documento {
  id: string;
  /** Nome dado pelo dono. */
  nome: string;
  /** Nome original do arquivo, ex.: alvara.pdf. */
  nomeArquivo: string;
  tipo: string;
  tamanho: number;
  criadoEm: string;
}

/** PDF, foto e texto abrem na tela; os outros documentos só podem ser baixados. */
export function podeVer(tipo: string) {
  return tipo === 'application/pdf' || tipo === 'text/plain' || tipo === 'text/csv' || tipo.startsWith('image/');
}

/**
 * Envia um arquivo em multipart/form-data. Na web, 'arquivo' é o File escolhido;
 * no celular, o React Native lê o arquivo a partir de { uri, name, type }.
 */
export async function enviarArquivo<T>(
  caminho: string,
  arquivo: File | { uri: string; name: string; type: string },
  campos: Record<string, string>,
  token: string | null,
): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.append(k, v);
  form.append('arquivo', arquivo as unknown as Blob);
  let resposta: Response;
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique sua internet.');
  }
  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const mensagem =
      typeof dados?.message === 'string'
        ? dados.message
        : 'Algo deu errado. Tente de novo.';
    throw new ErroApi(resposta.status, mensagem);
  }
  return dados as T;
}

/** Pedido que saiu do painel (GET /restaurantes/meu/pedidos/cancelados). */
export interface PedidoCancelado {
  id: string;
  tipo: 'recusado' | 'cancelado' | 'excluido';
  numero: string;
  comandaNumero: number | null;
  modo: Pedido['modo'];
  totalCentavos: number;
  /** "2x X-Burguer, 1x Suco". */
  itens: string;
  motivo: string | null;
  quem: string | null;
  em: string;
  pedidoCriadoEm: string;
}

/** Gestor da administração: só consulta o painel. */
export interface Gestor {
  id: string;
  nome: string;
  telefone: string;
  habilitado: boolean;
  criadoEm: string;
}
