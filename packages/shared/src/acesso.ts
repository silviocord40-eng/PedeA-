/**
 * O que cada profissional do restaurante pode acessar no painel, conforme a função.
 * O dono escolhe por função; sem escolha, valem os acessos padrão abaixo.
 * Cadastro de profissionais e permissões é só do dono.
 */
export const AREAS = ['pedidos', 'mesas', 'cardapio', 'entregadores', 'clientes', 'relatorios', 'loja'] as const;
export type Area = (typeof AREAS)[number];

export const ROTULO_AREA: Record<Area, string> = {
  pedidos: 'Pedidos',
  mesas: 'Mesas e QR Code',
  cardapio: 'Cardápio',
  entregadores: 'Entregadores',
  clientes: 'Clientes',
  relatorios: 'Relatórios gerenciais',
  loja: 'Minha loja (dados, horários, abrir e fechar)',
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
  caixa: ['pedidos', 'mesas', 'relatorios'],
  cozinheiro: ['pedidos'],
  auxiliar_cozinha: ['pedidos'],
  entregador: ['pedidos', 'entregadores'],
  gerente: AREAS,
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
