/**
 * O que cada profissional do restaurante pode acessar no painel, conforme a função.
 * O dono escolhe por função; sem escolha, valem os acessos padrão abaixo.
 * Cadastro de profissionais e permissões é só do dono.
 */
export const AREAS = [
  'pedidos',
  'cozinha',
  'mesas',
  'caixa',
  'cardapio',
  'entregadores',
  'entregas',
  'clientes',
  'relatorios',
  'loja',
  'excluir',
] as const;
export type Area = (typeof AREAS)[number];

export const ROTULO_AREA: Record<Area, string> = {
  pedidos: 'Acompanhar pedidos',
  /** Painel da cozinha: pedidos a produzir e em produção, com o tempo de cada um. Só começa o preparo e marca como pronto. */
  cozinha: 'Painel da cozinha',
  /** Com a loja no modo Balcão e delivery, é também quem lança as vendas do balcão. */
  mesas: 'Mesas e vendas no balcão',
  /** Comandas de cada pedido: o caixa recebe e fecha. */
  caixa: 'Caixa (fechar comandas)',
  cardapio: 'Cardápio',
  entregadores: 'Entregadores',
  /** As entregas que o restaurante escolheu para o próprio profissional fazer. */
  entregas: 'Minhas entregas',
  clientes: 'Clientes',
  relatorios: 'Relatórios financeiros',
  loja: 'Minha loja (dados, horários, abrir e fechar)',
  /** Apagar de vez um pedido, com motivo. Nenhuma função tem por padrão: o dono libera para quem ele quiser. */
  excluir: 'Excluir pedidos',
};

export const CARGOS = [
  'garcom',
  'atendente',
  'caixa',
  'cozinheiro',
  'auxiliar_cozinha',
  'entregador',
  'gerente',
  'outro',
] as const;
export type Cargo = (typeof CARGOS)[number];

export const PERMISSOES_PADRAO: Record<Cargo, readonly Area[]> = {
  garcom: ['pedidos', 'mesas'],
  atendente: ['pedidos', 'mesas'],
  caixa: ['pedidos', 'mesas', 'caixa', 'relatorios'],
  cozinheiro: ['pedidos', 'cozinha'],
  auxiliar_cozinha: ['pedidos', 'cozinha'],
  entregador: ['pedidos', 'entregadores', 'entregas'],
  // O gerente vê tudo do painel, menos a tela de quem faz as entregas; excluir pedidos, só se o dono liberar.
  gerente: AREAS.filter((a) => a !== 'entregas' && a !== 'excluir'),
  outro: ['pedidos'],
};

export type PermissoesCargos = Partial<Record<Cargo, Area[]>>;

/** Áreas de uma função, com a escolha do dono por cima do padrão. */
export function areasDoCargo(cargo: Cargo, escolhidas?: PermissoesCargos | null): Area[] {
  const lista = escolhidas?.[cargo] ?? PERMISSOES_PADRAO[cargo] ?? [];
  return AREAS.filter((a) => lista.includes(a));
}

/** Permissões completas de todas as funções (para mostrar e editar). */
export function permissoesCompletas(escolhidas?: PermissoesCargos | null): Record<Cargo, Area[]> {
  return Object.fromEntries(CARGOS.map((c) => [c, areasDoCargo(c, escolhidas)])) as Record<Cargo, Area[]>;
}

/** Função criada pelo dono (ex.: Barman, Recepcionista), com o nome e os acessos que ele escolher. */
export interface FuncaoCriada {
  id: string;
  nome: string;
  areas: Area[];
}

/**
 * O que um profissional acessa: os acessos escolhidos só para ele no cadastro, se tiver;
 * senão, os da função criada pelo dono; senão, os da função padrão.
 */
export function areasDoProfissional(
  cargo: Cargo,
  funcaoId: string | null | undefined,
  escolhidas?: PermissoesCargos | null,
  funcoes?: FuncaoCriada[] | null,
  proprias?: readonly Area[] | null,
): Area[] {
  if (proprias) return AREAS.filter((a) => proprias.includes(a));
  const criada = funcaoId ? funcoes?.find((f) => f.id === funcaoId) : undefined;
  if (criada) return AREAS.filter((a) => criada.areas.includes(a));
  return areasDoCargo(cargo, escolhidas);
}
