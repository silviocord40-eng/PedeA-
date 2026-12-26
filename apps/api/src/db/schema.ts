import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { Area, CardapioMesa, CodigosFiscais, FuncaoCriada, PermissoesCargos } from '@pedeai/shared';
import type { Horario } from '../comum/horarios.js';

/*
 * Esquema do banco do PedeAí (PostgreSQL).
 * Valores em dinheiro ficam em centavos (inteiro), nunca em ponto flutuante.
 */

/** Bytes de arquivo (PostgreSQL bytea). */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
  fromDriver: (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v as Uint8Array)),
});

const criadoEm = () => timestamp('criado_em', { withTimezone: true }).notNull().defaultNow();

/**
 * funcionario: profissional do restaurante com acesso ao painel, conforme a função.
 * gestor: pessoa da equipe do PedeAí que só consulta o painel da administração.
 */
export const papelUsuario = pgEnum('papel_usuario', [
  'cliente',
  'restaurante',
  'entregador',
  'admin',
  'funcionario',
  'gestor',
]);
export const situacaoCadastro = pgEnum('situacao_cadastro', ['pendente', 'aprovado', 'recusado']);
export const modoPedido = pgEnum('modo_pedido', ['delivery', 'mesa', 'retirada', 'balcao']);
export const statusPedido = pgEnum('status_pedido', [
  'aguardando_pagamento',
  'pago',
  'recebido',
  'aceito',
  'recusado',
  'em_preparo',
  'pronto',
  'em_rota',
  'entregue',
  'servido',
  'cancelado',
]);
export const statusCobranca = pgEnum('status_cobranca', ['pendente', 'paga', 'falhou', 'estornada', 'em_analise', 'estorno_pendente']);
/** pix e cartao (crédito) são pagos pelo app; as outras, na entrega ou na retirada. */
export const formaPagamento = pgEnum('forma_pagamento', [
  'pix',
  'cartao',
  'dinheiro',
  'debito',
  'pix_entrega',
  'credito_entrega',
]);
export const situacaoComanda = pgEnum('situacao_comanda', ['aberta', 'fechada', 'cancelada']);
/** Como o caixa recebeu a comanda; "app" = já pago pelo app (Pix ou crédito online). */
export const formaRecebimento = pgEnum('forma_recebimento', ['dinheiro', 'debito', 'credito', 'pix', 'app']);

/** Qualquer pessoa que entra no app: cliente, equipe do restaurante, entregador ou admin. */
export const usuarios = pgTable('usuarios', {
  id: uuid('id').primaryKey().defaultRandom(),
  nome: text('nome').notNull(),
  telefone: text('telefone').notNull().unique(),
  email: text('email'),
  /** Senha com scrypt (sal:hash em hex). null = conta antiga, só com código por SMS. */
  senhaHash: text('senha_hash'),
  /** Erros de senha seguidos e até quando o login por senha fica travado. */
  tentativasSenha: integer('tentativas_senha').notNull().default(0),
  senhaTravadaAte: timestamp('senha_travada_ate', { withTimezone: true }),
  papel: papelUsuario('papel').notNull().default('cliente'),
  /** Endereço de entrega do cliente, escolhido no mapa (vem preenchido no próximo pedido). */
  endereco: text('endereco'),
  complemento: text('complemento'),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  /** CPF (só dígitos), pedido no primeiro pagamento pelo app: o gateway exige CPF de quem paga. */
  cpf: text('cpf'),
  /** Cadastro do cliente no gateway de pagamento, criado no primeiro pagamento pelo app. */
  gatewayClienteId: text('gateway_cliente_id'),
  /** O cliente apagou a conta: os dados pessoais saem e ninguém mais entra com ela; os pedidos ficam, sem nome. */
  excluidoEm: timestamp('excluido_em', { withTimezone: true }),
  criadoEm: criadoEm(),
});

/** Gestores da administração: pessoas que o administrador cadastra para consultar o painel, sem alterar nada. */
export const gestores = pgTable('gestores', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: uuid('usuario_id')
    .notNull()
    .unique()
    .references(() => usuarios.id, { onDelete: 'cascade' }),
  /** Desabilitado: continua na lista, mas não entra no painel. */
  habilitado: boolean('habilitado').notNull().default(true),
  criadoEm: criadoEm(),
});

export const enderecos = pgTable('enderecos', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: uuid('usuario_id')
    .notNull()
    .references(() => usuarios.id, { onDelete: 'cascade' }),
  apelido: text('apelido'),
  cep: text('cep').notNull(),
  logradouro: text('logradouro').notNull(),
  numero: text('numero').notNull(),
  complemento: text('complemento'),
  bairro: text('bairro').notNull(),
  cidade: text('cidade').notNull(),
  uf: text('uf').notNull(),
  latitude: text('latitude'),
  longitude: text('longitude'),
});

export const restaurantes = pgTable('restaurantes', {
  id: uuid('id').primaryKey().defaultRandom(),
  donoId: uuid('dono_id')
    .notNull()
    .references(() => usuarios.id),
  nome: text('nome').notNull(),
  cnpj: text('cnpj').notNull().unique(),
  telefone: text('telefone').notNull(),
  /** WhatsApp da loja (+55...), usado no botão fixo de WhatsApp da página do restaurante. null = sem WhatsApp. */
  whatsapp: text('whatsapp'),
  enderecoTexto: text('endereco_texto').notNull(),
  /** Imagens enviadas pelo app (caminho /imagens/<id>). */
  logoUrl: text('logo_url'),
  /** Endereço curto do link de pedidos do restaurante: /r/<slug>. */
  slug: text('slug').unique(),
  aceitaRetirada: boolean('aceita_retirada').notNull().default(true),
  /** Tempo estimado, em minutos, que o cliente vê antes de pedir. */
  tempoEntregaMin: integer('tempo_entrega_min').notNull().default(40),
  tempoEntregaMax: integer('tempo_entrega_max').notNull().default(60),
  tempoRetiradaMin: integer('tempo_retirada_min').notNull().default(15),
  tempoRetiradaMax: integer('tempo_retirada_max').notNull().default(25),
  /** O que cada função pode acessar no painel; null = acessos padrão. */
  permissoesCargos: jsonb('permissoes_cargos').$type<PermissoesCargos>(),
  /** Funções que o dono criou, cada uma com o nome e os acessos dela. */
  funcoes: jsonb('funcoes').$type<FuncaoCriada[]>().notNull().default([]),
  /**
   * O dono escolhe em Minha loja: mesas e delivery (`atendeMesas`), balcão e delivery (`atendeBalcao`) ou somente
   * delivery (nenhum dos dois). Mesas e balcão não ficam ligados juntos.
   */
  atendeMesas: boolean('atende_mesas').notNull().default(true),
  /** Balcão: a equipe lança no painel a venda de quem pede na loja, sem mesa. */
  atendeBalcao: boolean('atende_balcao').notNull().default(false),
  /**
   * Atendimento das mesas: "digital" = o cliente pede pelo QR Code; "manual" = o cardápio é impresso,
   * o garçom anota e lança o pedido no painel (o QR Code só mostra o cardápio e a comanda).
   */
  cardapioMesa: text('cardapio_mesa').$type<CardapioMesa>().notNull().default('digital'),
  /**
   * Mesas distribuídas entre os garçons: o dono escolhe em Minha loja as mesas de cada garçom, e só o garçom da
   * mesa é avisado dos pedidos dela. Sem distribuição, todos os garçons atendem (e são avisados de) todas as mesas.
   */
  distribuirMesas: boolean('distribuir_mesas').notNull().default(false),
  /** O restaurante paga comissão aos garçons sobre os pedidos de mesa. */
  comissaoGarcons: boolean('comissao_garcons').notNull().default(false),
  fotoUrl: text('foto_url'),
  /** Texto curto que aparece no cardápio (especialidade, história da casa...). */
  descricao: text('descricao'),
  /** Dias e horário de atendimento: [{ dia: 0-6 (domingo = 0), abre: "11:00", fecha: "15:00" }]. */
  horarios: jsonb('horarios').$type<Horario[]>().notNull().default([]),
  cidade: text('cidade').notNull().default('Vila Velha'),
  uf: text('uf').notNull().default('ES'),
  situacao: situacaoCadastro('situacao').notNull().default('pendente'),
  aberto: boolean('aberto').notNull().default(false),
  aceitaDelivery: boolean('aceita_delivery').notNull().default(true),
  /** Taxa fixa ou, cobrando por distância, a taxa base que cobre os primeiros `distanciaInclusaMetros`. */
  taxaEntregaCentavos: integer('taxa_entrega_centavos').notNull().default(0),
  /** Cobrança por distância: valor de cada km a mais. null = taxa fixa (regras em @pedeai/shared). */
  taxaPorKmCentavos: integer('taxa_por_km_centavos'),
  distanciaInclusaMetros: integer('distancia_inclusa_metros').notNull().default(0),
  /** Pedidos a partir deste valor (produtos, já com descontos) não pagam entrega. null = sem entrega grátis. */
  entregaGratisAcimaCentavos: integer('entrega_gratis_acima_centavos'),
  /** Distância máxima de entrega; null = sem limite. */
  raioEntregaMetros: integer('raio_entrega_metros'),
  /** Ponto da loja no mapa, de onde a distância da entrega é medida. */
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  /**
   * Gateway em que a loja já recebe pelo app ("mercado_pago"; a conta fica em contas_mercado_pago). null = ainda não
   * conectou, ou o Mercado Pago recusou o acesso: o cliente só paga na entrega ou na retirada.
   */
  contaGateway: text('conta_gateway'),
  /** Conta no Asaas, o gateway antigo. Não é mais usada. */
  contaGatewayId: text('conta_gateway_id'),
  contaGatewayEmail: text('conta_gateway_email'),
  contaGatewayCriadaEm: timestamp('conta_gateway_criada_em', { withTimezone: true }),
  /** Formas que o dono marcou em Minha loja > Pagamentos (a loja nova começa sem nenhuma); o que vale de verdade sai de `formasDaLoja`. */
  recebeOnline: boolean('recebe_online').notNull().default(false),
  recebeNaEntrega: boolean('recebe_na_entrega').notNull().default(false),
  /** Numeração das comandas: recomeça em 1 a cada dia (dia local, AAAA-MM-DD). */
  ultimaComanda: integer('ultima_comanda').notNull().default(0),
  diaUltimaComanda: text('dia_ultima_comanda'),
  criadoEm: criadoEm(),
});

/** Plano único: R$ 89,00/mês, 30 dias de teste, 3 dias de carência (regras em @pedeai/shared). */
export const assinaturas = pgTable('assinaturas', {
  id: uuid('id').primaryKey().defaultRandom(),
  restauranteId: uuid('restaurante_id')
    .notNull()
    .unique()
    .references(() => restaurantes.id, { onDelete: 'cascade' }),
  testeIniciadoEm: timestamp('teste_iniciado_em', { withTimezone: true }).notNull(),
  pagoAte: timestamp('pago_ate', { withTimezone: true }),
  assinaturaGatewayId: text('assinatura_gateway_id'),
  criadoEm: criadoEm(),
});

export const cobrancasAssinatura = pgTable('cobrancas_assinatura', {
  id: uuid('id').primaryKey().defaultRandom(),
  assinaturaId: uuid('assinatura_id')
    .notNull()
    .references(() => assinaturas.id, { onDelete: 'cascade' }),
  valorCentavos: integer('valor_centavos').notNull(),
  referenteA: timestamp('referente_a', { withTimezone: true }).notNull(),
  status: statusCobranca('status').notNull().default('pendente'),
  cobrancaGatewayId: text('cobranca_gateway_id'),
  criadoEm: criadoEm(),
});

/** Entregadores são da equipe de cada restaurante, convidados pelo telefone. */
export const entregadores = pgTable(
  'entregadores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    nome: text('nome').notNull(),
    telefone: text('telefone').notNull(),
    marcaMoto: text('marca_moto'),
    /** Última posição enviada pelo celular do entregador (só aparece para o cliente com o pedido em rota). */
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    localizacaoEm: timestamp('localizacao_em', { withTimezone: true }),
    modeloMoto: text('modelo_moto'),
    fotoUrl: text('foto_url'),
    disponivel: boolean('disponivel').notNull().default(false),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex('entregador_restaurante_telefone').on(t.restauranteId, t.telefone)],
);

/**
 * Equipe do restaurante (garçons, cozinha, caixa, entregadores...). Quem tem o cargo de entregador
 * ganha também um registro em "entregadores", usado para despachar os pedidos e no app do entregador.
 */
export const funcionarios = pgTable(
  'funcionarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    nome: text('nome').notNull(),
    telefone: text('telefone'),
    /** garcom, atendente, caixa, cozinheiro, auxiliar_cozinha, entregador, gerente ou outro. */
    cargo: text('cargo').notNull(),
    /** Nome do cargo quando é "outro" (ex.: Barman). */
    cargoDescricao: text('cargo_descricao'),
    /** Função criada pelo dono (id em restaurantes.funcoes). Com ela, o cargo é "outro" e o nome vem da função. */
    funcaoId: text('funcao_id'),
    /** O que a pessoa faz no restaurante, em texto livre. */
    funcaoDescricao: text('funcao_descricao'),
    /** Acessos ao painel escolhidos só para esta pessoa. null = segue os da função. */
    areas: jsonb('areas').$type<Area[]>(),
    endereco: text('endereco'),
    /** Só para garçom: comissão em pontos-base (1000 = 10%). */
    comissaoPontosBase: integer('comissao_pontos_base'),
    /** Salário por mês (opcional). Só o dono vê; entra sozinho nas despesas fixas, como folha de pagamento. */
    salarioCentavos: integer('salario_centavos'),
    fotoUrl: text('foto_url'),
    /** Conta para o profissional entrar no painel com o celular e a senha dele. */
    usuarioId: uuid('usuario_id')
      .unique()
      .references(() => usuarios.id),
    /** Desabilitado: continua cadastrado e nos relatórios, mas não entra no painel nem é escolhido como garçom. */
    habilitado: boolean('habilitado').notNull().default(true),
    /** Registro de entregador ligado a este profissional (cargo entregador). */
    entregadorId: uuid('entregador_id').references(() => entregadores.id),
    /** false = removido: some da equipe e dos relatórios. */
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
  },
  (t) => [index('funcionario_restaurante').on(t.restauranteId)],
);

/**
 * Horários em que o profissional não está disponível, como no Agendar. Pontual: `inicio` e `fim`. Recorrente: `dia`
 * da semana (0 = domingo), `de` e `ate` em HH:MM no horário de Brasília (regras em @pedeai/shared).
 */
export const bloqueiosProfissional = pgTable(
  'bloqueios_profissional',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    funcionarioId: uuid('funcionario_id')
      .notNull()
      .references(() => funcionarios.id, { onDelete: 'cascade' }),
    inicio: timestamp('inicio', { withTimezone: true }),
    fim: timestamp('fim', { withTimezone: true }),
    dia: integer('dia'),
    de: text('de'),
    ate: text('ate'),
    /** Só o dono vê. */
    motivo: text('motivo'),
    criadoEm: criadoEm(),
  },
  (t) => [
    index('bloqueio_funcionario').on(t.funcionarioId),
    check(
      'bloqueio_pontual_ou_recorrente',
      sql`(${t.inicio} is not null and ${t.fim} is not null and ${t.dia} is null) or (${t.inicio} is null and ${t.dia} is not null and ${t.de} is not null and ${t.ate} is not null)`,
    ),
  ],
);

export const mesas = pgTable(
  'mesas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    numero: text('numero').notNull(),
    /** Parte do link do QR Code da mesa; difícil de adivinhar. */
    codigoQr: text('codigo_qr').notNull().unique(),
    ativa: boolean('ativa').notNull().default(true),
    /** Garçom responsável pela mesa: os pedidos dela contam para a comissão dele. */
    garcomId: uuid('garcom_id').references(() => funcionarios.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('mesa_restaurante_numero').on(t.restauranteId, t.numero)],
);

/** Conta aberta de uma mesa; os pedidos se acumulam até o pagamento no caixa ou na maquininha. */
export const contasMesa = pgTable('contas_mesa', {
  id: uuid('id').primaryKey().defaultRandom(),
  mesaId: uuid('mesa_id')
    .notNull()
    .references(() => mesas.id),
  abertaEm: timestamp('aberta_em', { withTimezone: true }).notNull().defaultNow(),
  pagaEm: timestamp('paga_em', { withTimezone: true }),
  /** O cliente pediu, pelo QR Code, para fechar a comanda; e como prefere pagar (opcional). */
  fechamentoPedidoEm: timestamp('fechamento_pedido_em', { withTimezone: true }),
  formaPreferida: formaRecebimento('forma_preferida'),
});

export const categorias = pgTable('categorias', {
  id: uuid('id').primaryKey().defaultRandom(),
  restauranteId: uuid('restaurante_id')
    .notNull()
    .references(() => restaurantes.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  ordem: integer('ordem').notNull().default(0),
  /** Desativada: a categoria e os itens dela somem do cardápio do cliente. */
  ativa: boolean('ativa').notNull().default(true),
});

export const itensCardapio = pgTable(
  'itens_cardapio',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    categoriaId: uuid('categoria_id').references(() => categorias.id, { onDelete: 'set null' }),
    nome: text('nome').notNull(),
    descricao: text('descricao'),
    precoCentavos: integer('preco_centavos').notNull(),
    /** Quanto custa fazer o item (opcional). Só o dono vê; serve para calcular o lucro. */
    custoCentavos: integer('custo_centavos'),
    fotoUrl: text('foto_url'),
    /** Tempo de preparo em minutos (opcional). */
    tempoPreparoMin: integer('tempo_preparo_min'),
    /** Programa de fidelidade: a cada N unidades compradas, o cliente ganha 1 grátis. null = fora do programa. */
    fidelidadeMeta: integer('fidelidade_meta'),
    /** Unidades em estoque: cada pedido baixa sozinho e, no zero, o item some do cardápio. null = sem controle. */
    estoque: integer('estoque'),
    /** Avisa para repor quando o estoque chega a esta quantidade. null = usa o padrão (@pedeai/shared). */
    estoqueMinimo: integer('estoque_minimo'),
    /** Códigos de imposto da nota fiscal, passados pelo contador. null = usa o padrão da loja (contas_fiscais). */
    ncm: text('ncm'),
    cfop: text('cfop'),
    csosn: text('csosn'),
    cest: text('cest'),
    origem: text('origem'),
    disponivel: boolean('disponivel').notNull().default(true),
    ordem: integer('ordem').notNull().default(0),
  },
  (t) => [index('item_restaurante').on(t.restauranteId)],
);

/** Grupo de adicionais de um item, ex.: "Ponto da carne" (escolha 1) ou "Extras" (até 3). */
export const gruposAdicionais = pgTable('grupos_adicionais', {
  id: uuid('id').primaryKey().defaultRandom(),
  itemId: uuid('item_id')
    .notNull()
    .references(() => itensCardapio.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  minimo: integer('minimo').notNull().default(0),
  maximo: integer('maximo').notNull().default(1),
});

export const adicionais = pgTable('adicionais', {
  id: uuid('id').primaryKey().defaultRandom(),
  grupoId: uuid('grupo_id')
    .notNull()
    .references(() => gruposAdicionais.id, { onDelete: 'cascade' }),
  nome: text('nome').notNull(),
  precoCentavos: integer('preco_centavos').notNull().default(0),
});

export const pedidos = pgTable(
  'pedidos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id),
    clienteId: uuid('cliente_id').references(() => usuarios.id),
    modo: modoPedido('modo').notNull(),
    status: statusPedido('status').notNull(),
    // delivery
    enderecoId: uuid('endereco_id').references(() => enderecos.id),
    /** Endereço de entrega copiado no momento do pedido. */
    enderecoEntrega: text('endereco_entrega'),
    /** Apartamento, bloco, ponto de referência. */
    complementoEntrega: text('complemento_entrega'),
    /** Ponto exato no mapa: o entregador abre o Maps direto nele. */
    latitudeEntrega: doublePrecision('latitude_entrega'),
    longitudeEntrega: doublePrecision('longitude_entrega'),
    /** Celular do cliente do delivery, para o restaurante e o entregador ligarem se precisar. */
    telefoneCliente: text('telefone_cliente'),
    formaPagamento: formaPagamento('forma_pagamento'),
    /** Dinheiro: o cliente paga com uma nota maior e o entregador leva o troco. */
    trocoParaCentavos: integer('troco_para_centavos'),
    entregadorId: uuid('entregador_id').references(() => entregadores.id),
    codigoEntrega: text('codigo_entrega'),
    taxaEntregaCentavos: integer('taxa_entrega_centavos').notNull().default(0),
    /** Distância da loja até o ponto de entrega (em linha reta), quando a loja cobra por distância. */
    distanciaEntregaMetros: integer('distancia_entrega_metros'),
    pagamentoGatewayId: text('pagamento_gateway_id'),
    // mesa
    contaMesaId: uuid('conta_mesa_id').references(() => contasMesa.id),
    /** Nome que o cliente da mesa informa (não precisa de conta para pedir na mesa). */
    nomeCliente: text('nome_cliente'),
    /** CPF (só dígitos) para a nota fiscal, nas lojas que emitem. */
    cpfNota: text('cpf_nota'),
    /** Garçom que atendeu o pedido da mesa e a comissão dele naquele momento (pontos-base: 1000 = 10%). */
    garcomId: uuid('garcom_id').references(() => funcionarios.id, { onDelete: 'set null' }),
    comissaoPontosBase: integer('comissao_pontos_base'),
    subtotalCentavos: integer('subtotal_centavos').notNull(),
    totalCentavos: integer('total_centavos').notNull(),
    observacao: text('observacao'),
    /** Avaliação do cliente depois que o pedido chega: nota de 0 a 10 e um comentário opcional. */
    avaliacaoNota: integer('avaliacao_nota'),
    avaliacaoObservacao: text('avaliacao_observacao'),
    avaliadoEm: timestamp('avaliado_em', { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index('pedido_restaurante_status').on(t.restauranteId, t.status)],
);

export const itensPedido = pgTable('itens_pedido', {
  id: uuid('id').primaryKey().defaultRandom(),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').references(() => itensCardapio.id, { onDelete: 'set null' }),
  /** Nome e preço copiados no momento do pedido, para o histórico não mudar se o cardápio mudar. */
  nome: text('nome').notNull(),
  precoUnitarioCentavos: integer('preco_unitario_centavos').notNull(),
  /** Custo do item no momento do pedido, se o dono informou. */
  custoUnitarioCentavos: integer('custo_unitario_centavos'),
  quantidade: integer('quantidade').notNull(),
  adicionaisTexto: text('adicionais_texto'),
  observacao: text('observacao'),
  /** Brinde do programa de fidelidade: o item sai de graça (só os adicionais são cobrados). */
  brinde: boolean('brinde').notNull().default(false),
  /** Estas unidades já saíram do estoque: se o pedido for cancelado ou excluído, elas voltam. */
  estoqueBaixado: boolean('estoque_baixado').notNull().default(false),
});

/** Valores por forma de pagamento recebida no caixa. */
export type ValoresPorForma = Record<string, number | null>;

/**
 * Caixa (turno): aberto com o fundo de troco e fechado com a contagem. Só um aberto por restaurante.
 * No fechamento, guarda o esperado (pelas comandas recebidas no turno) e o contado, por forma.
 */
export const caixas = pgTable(
  'caixas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    valorInicialCentavos: integer('valor_inicial_centavos').notNull().default(0),
    abertoPor: uuid('aberto_por').references(() => usuarios.id, { onDelete: 'set null' }),
    abertoEm: timestamp('aberto_em', { withTimezone: true }).notNull().defaultNow(),
    fechadoPor: uuid('fechado_por').references(() => usuarios.id, { onDelete: 'set null' }),
    fechadoEm: timestamp('fechado_em', { withTimezone: true }),
    esperado: jsonb('esperado').$type<ValoresPorForma>(),
    contado: jsonb('contado').$type<ValoresPorForma>(),
    observacao: text('observacao'),
  },
  (t) => [
    uniqueIndex('caixa_aberto_por_restaurante').on(t.restauranteId).where(sql`${t.fechadoEm} is null`),
    index('caixa_restaurante_aberto_em').on(t.restauranteId, t.abertoEm),
  ],
);

/** Dados do cliente que o caixa completa quando a nota precisa deles (na entrega, a Sefaz exige CPF e endereço). */
export interface DadosDaNota {
  cpf?: string;
  logradouro?: string;
  numero?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string;
}

/**
 * Loja que escolheu "Com fiscal" em Minha loja: a conta que o dono contratou no emissor (Focus NFe).
 * Sem registro, ou com `ativo` desligado, a loja é "Sem fiscal" e nenhuma nota é emitida.
 */
export const contasFiscais = pgTable('contas_fiscais', {
  restauranteId: uuid('restaurante_id')
    .primaryKey()
    .references(() => restaurantes.id, { onDelete: 'cascade' }),
  ativo: boolean('ativo').notNull().default(false),
  /** Chave de acesso do emissor, cifrada (comum/segredo.ts). */
  chave: text('chave'),
  /** Ambiente da chave: "homologacao" (teste, sem valor fiscal) ou "producao". */
  ambiente: text('ambiente').$type<'homologacao' | 'producao'>().notNull().default('homologacao'),
  /** O emissor recusou a chave: o dono precisa colar outra. */
  chaveRecusada: boolean('chave_recusada').notNull().default(false),
  /** Códigos de imposto dos produtos que não têm código próprio. */
  padrao: jsonb('padrao').$type<CodigosFiscais>().notNull(),
  criadoEm: criadoEm(),
});

/**
 * Nota fiscal (NFC-e) de uma venda paga: uma comanda ou, na mesa fechada de uma vez, todas as comandas da conta.
 * O registro continua mesmo se o pedido for excluído.
 */
export const notasFiscais = pgTable(
  'notas_fiscais',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    /** pendente = na fila; rejeitada = falta corrigir algo (o motivo está em `mensagem`). */
    situacao: text('situacao')
      .$type<'pendente' | 'autorizada' | 'rejeitada' | 'cancelada'>()
      .notNull()
      .default('pendente'),
    ambiente: text('ambiente').$type<'homologacao' | 'producao'>().notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    /** Números das comandas, para achar a venda depois. */
    numerosComandas: jsonb('numeros_comandas').$type<number[]>().notNull(),
    dados: jsonb('dados').$type<DadosDaNota>().notNull().default({}),
    mensagem: text('mensagem'),
    numero: text('numero'),
    serie: text('serie'),
    chave: text('chave'),
    /** Página da nota para ver e imprimir. */
    url: text('url'),
    autorizadaEm: timestamp('autorizada_em', { withTimezone: true }),
    /** Pedido cancelado ou comanda reaberta: a nota precisa ser cancelada, com este motivo. */
    cancelarMotivo: text('cancelar_motivo'),
    /** O emissor não aceitou cancelar (ex.: passou do prazo): resolver com o contador. */
    cancelamentoErro: text('cancelamento_erro'),
    canceladaEm: timestamp('cancelada_em', { withTimezone: true }),
    tentativas: integer('tentativas').notNull().default(0),
    proximaTentativaEm: timestamp('proxima_tentativa_em', { withTimezone: true }).notNull().defaultNow(),
    /** Trava de quem está falando com o emissor agora: evita enviar a mesma nota duas vezes. */
    enviandoDesde: timestamp('enviando_desde', { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index('nota_fiscal_fila').on(t.situacao, t.proximaTentativaEm), index('nota_fiscal_restaurante').on(t.restauranteId, t.criadoEm)],
);

/**
 * Comanda de um pedido, para o caixa fechar. Nasce quando o pedido chega ao restaurante
 * (mesa, pagamento na entrega ou depois de pago pelo app) e é cancelada junto com o pedido.
 */
export const comandas = pgTable(
  'comandas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    pedidoId: uuid('pedido_id')
      .notNull()
      .unique()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    /** Número do dia: 1, 2, 3... */
    numero: integer('numero').notNull(),
    /** Dia local (AAAA-MM-DD) em que a comanda foi aberta. */
    dia: text('dia').notNull(),
    situacao: situacaoComanda('situacao').notNull().default('aberta'),
    valorCentavos: integer('valor_centavos').notNull(),
    /** Preenchidos no fechamento. null em forma = não informada (ex.: conta da mesa fechada sem escolher). */
    forma: formaRecebimento('forma'),
    recebidoCentavos: integer('recebido_centavos'),
    trocoCentavos: integer('troco_centavos'),
    fechadaPor: uuid('fechada_por').references(() => usuarios.id, { onDelete: 'set null' }),
    /** Caixa (turno) em que a comanda foi recebida. */
    caixaId: uuid('caixa_id').references(() => caixas.id, { onDelete: 'set null' }),
    /** Última nota fiscal emitida para esta venda (lojas "Com fiscal"). */
    notaFiscalId: uuid('nota_fiscal_id').references(() => notasFiscais.id, { onDelete: 'set null' }),
    abertaEm: timestamp('aberta_em', { withTimezone: true }).notNull().defaultNow(),
    fechadaEm: timestamp('fechada_em', { withTimezone: true }),
  },
  (t) => [index('comanda_restaurante_dia').on(t.restauranteId, t.dia), index('comanda_restaurante_situacao').on(t.restauranteId, t.situacao)],
);

/** Histórico de cada mudança de status: quem mudou e quando. */
export const historicoStatusPedido = pgTable('historico_status_pedido', {
  id: uuid('id').primaryKey().defaultRandom(),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  de: statusPedido('de'),
  para: statusPedido('para').notNull(),
  ator: text('ator').notNull(),
  usuarioId: uuid('usuario_id').references(() => usuarios.id),
  /** Por que o restaurante recusou ou cancelou. Só o restaurante vê. */
  motivo: text('motivo'),
  criadoEm: criadoEm(),
});

/** Resumo de cada pedido excluído do painel (o pedido em si é apagado), com o motivo e quem excluiu. */
export const pedidosExcluidos = pgTable(
  'pedidos_excluidos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    /** Número do pedido, como aparecia no painel. */
    numero: text('numero').notNull(),
    comandaNumero: integer('comanda_numero'),
    modo: modoPedido('modo').notNull(),
    status: statusPedido('status').notNull(),
    totalCentavos: integer('total_centavos').notNull(),
    /** Ex.: "2x X-Burguer, 1x Suco". */
    itensTexto: text('itens_texto').notNull(),
    motivo: text('motivo').notNull(),
    usuarioId: uuid('usuario_id').references(() => usuarios.id, { onDelete: 'set null' }),
    pedidoCriadoEm: timestamp('pedido_criado_em', { withTimezone: true }).notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [index('pedido_excluido_restaurante').on(t.restauranteId, t.criadoEm)],
);

/** Códigos de login enviados por SMS. Guardamos só o hash do código. */
export const codigosLogin = pgTable(
  'codigos_login',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    telefone: text('telefone').notNull(),
    codigoHash: text('codigo_hash').notNull(),
    expiraEm: timestamp('expira_em', { withTimezone: true }).notNull(),
    tentativas: integer('tentativas').notNull().default(0),
    usadoEm: timestamp('usado_em', { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index('codigo_login_telefone').on(t.telefone, t.criadoEm)],
);

/** Conta do Mercado Pago de cada loja, conectada pelo dono. O dinheiro dos pedidos cai direto nela. */
export const contasMercadoPago = pgTable('contas_mercado_pago', {
  restauranteId: uuid('restaurante_id')
    .primaryKey()
    .references(() => restaurantes.id, { onDelete: 'cascade' }),
  mpUserId: text('mp_user_id').notNull(),
  /** Tokens cifrados (comum/segredo.ts). */
  accessToken: text('access_token').notNull(),
  refreshToken: text('refresh_token').notNull(),
  expiraEm: timestamp('expira_em', { withTimezone: true }).notNull(),
  /** Conta de teste: nada é cobrado de verdade. */
  teste: boolean('teste').notNull().default(false),
  /** Nome ou e-mail da conta, só para o dono reconhecer. */
  nome: text('nome'),
  /** O Mercado Pago recusou o acesso: o dono precisa conectar de novo. */
  reconectar: boolean('reconectar').notNull().default(false),
  criadoEm: criadoEm(),
});

/** Cobrança de um pedido de delivery no gateway (Pix ou cartão). */
export const pagamentos = pgTable(
  'pagamentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pedidoId: uuid('pedido_id')
      .notNull()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    forma: formaPagamento('forma').notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    status: statusCobranca('status').notNull().default('pendente'),
    gateway: text('gateway').notNull(),
    gatewayId: text('gateway_id').notNull(),
    pixCopiaECola: text('pix_copia_e_cola'),
    urlPagamento: text('url_pagamento'),
    /** Pagamento aprovado dentro da cobrança (no Mercado Pago, a cobrança é a página e aceita várias tentativas). */
    gatewayPagamentoId: text('gateway_pagamento_id'),
    /** Última vez que a situação foi conferida no gateway. */
    conferidoEm: timestamp('conferido_em', { withTimezone: true }),
    /** Estorno que o gateway ainda não concluiu (ex.: loja sem saldo): o motivo, e quando foi tentado. */
    estornoErro: text('estorno_erro'),
    estornoTentadoEm: timestamp('estorno_tentado_em', { withTimezone: true }),
    estornoTentativas: integer('estorno_tentativas').notNull().default(0),
    pagoEm: timestamp('pago_em', { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex('pagamento_gateway').on(t.gateway, t.gatewayId)],
);

/** Celulares que recebem notificações push de um usuário (token do Expo). */
export const dispositivos = pgTable('dispositivos', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: uuid('usuario_id')
    .notNull()
    .references(() => usuarios.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  plataforma: text('plataforma').notNull(),
  criadoEm: criadoEm(),
});

/**
 * Fotos enviadas pelo app (logomarca, foto do restaurante, produtos, entregadores).
 * Ficam no próprio banco, já reduzidas pelo app (até ~1 MB), para funcionar em qualquer hospedagem.
 */
export const imagens = pgTable('imagens', {
  id: uuid('id').primaryKey().defaultRandom(),
  usuarioId: uuid('usuario_id')
    .notNull()
    .references(() => usuarios.id, { onDelete: 'cascade' }),
  tipo: text('tipo').notNull(),
  dados: bytea('dados').notNull(),
  criadoEm: criadoEm(),
});

/**
 * Despesas do restaurante (aluguel, folha, água, luz...), para o lucro líquido dos relatórios.
 * "fixa" se repete todo mês, de `data` (primeiro dia do mês de início) até `fimMes` (AAAA-MM, opcional);
 * "avulsa" é um gasto de um dia só (`data`, AAAA-MM-DD).
 */
export const despesas = pgTable(
  'despesas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    descricao: text('descricao').notNull(),
    categoria: text('categoria').notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    tipo: text('tipo').$type<'fixa' | 'avulsa'>().notNull(),
    /** Compra de fornecedor: quem vendeu e o número da nota fiscal. */
    fornecedorId: uuid('fornecedor_id').references(() => fornecedores.id),
    numeroNf: text('numero_nf'),
    /** Salário lançado sozinho pelo cadastro do profissional: só muda em Profissionais. */
    funcionarioId: uuid('funcionario_id').references(() => funcionarios.id, { onDelete: 'set null' }),
    data: text('data').notNull(),
    fimMes: text('fim_mes'),
    criadoEm: criadoEm(),
  },
  (t) => [index('despesa_restaurante').on(t.restauranteId)],
);

/** Fornecedores do restaurante. Removido = ativo false (continua nas despesas antigas). */
export const fornecedores = pgTable(
  'fornecedores',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    nome: text('nome').notNull(),
    /** Só os 14 dígitos. */
    cnpj: text('cnpj').notNull(),
    telefone: text('telefone'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
  },
  (t) => [index('fornecedor_restaurante').on(t.restauranteId)],
);

/**
 * Documentação do restaurante: arquivos que o dono guarda no painel (alvará, contrato, notas...),
 * cada um com o nome que ele escolheu. Ficam no próprio banco, como as fotos.
 */
export const documentos = pgTable(
  'documentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    restauranteId: uuid('restaurante_id')
      .notNull()
      .references(() => restaurantes.id, { onDelete: 'cascade' }),
    /** Nome dado pelo dono, ex.: "Alvará de funcionamento 2026". */
    nome: text('nome').notNull(),
    /** Nome original do arquivo, ex.: "alvara.pdf" (usado no download). */
    nomeArquivo: text('nome_arquivo').notNull(),
    tipo: text('tipo').notNull(),
    tamanho: integer('tamanho').notNull(),
    dados: bytea('dados').notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [index('documento_restaurante').on(t.restauranteId)],
);
