import type { Pedido, StatusPedido } from '@/lib/api';

/**
 * Etapas do painel de pedidos do restaurante, na ordem em que o pedido anda:
 * aguardando o restaurante (pago pelo app, ou a pagar na mesa, na entrega ou na retirada), na fila da cozinha,
 * em preparo, pronto, saiu para entrega e entregue. Fila, preparo e pronto seguem o que a cozinha marca no painel dela.
 * Recusados e cancelados ficam por último.
 */
export type EtapaPainel = 'aguardando' | 'na_fila' | 'em_preparo' | 'pronto' | 'em_rota' | 'entregue' | 'cancelado';

export const ETAPAS: { etapa: EtapaPainel; rotulo: string }[] = [
  { etapa: 'aguardando', rotulo: 'Aguardando o restaurante' },
  { etapa: 'na_fila', rotulo: 'Na fila da cozinha' },
  { etapa: 'em_preparo', rotulo: 'Em preparo' },
  { etapa: 'pronto', rotulo: 'Pronto' },
  { etapa: 'em_rota', rotulo: 'Saiu para entrega' },
  { etapa: 'entregue', rotulo: 'Entregue' },
  { etapa: 'cancelado', rotulo: 'Recusado ou cancelado' },
];

const ETAPA_DO_STATUS: Record<StatusPedido, EtapaPainel> = {
  aguardando_pagamento: 'aguardando',
  pago: 'aguardando',
  recebido: 'aguardando',
  aceito: 'na_fila',
  em_preparo: 'em_preparo',
  pronto: 'pronto',
  em_rota: 'em_rota',
  entregue: 'entregue',
  servido: 'entregue',
  recusado: 'cancelado',
  cancelado: 'cancelado',
};

export const etapaDoPedido = (p: Pedido): EtapaPainel => ETAPA_DO_STATUS[p.status];

const ORDEM_ETAPA = Object.fromEntries(ETAPAS.map((e, i) => [e.etapa, i])) as Record<EtapaPainel, number>;

/** Etapas em que o pedido já terminou. */
export const etapaFinal = (e: EtapaPainel) => e === 'entregue' || e === 'cancelado';

/**
 * Ordena pela etapa (pago → entregue). Dentro da mesma etapa, o que ainda está em andamento
 * vem do mais antigo para o mais novo (o que espera há mais tempo primeiro);
 * o que terminou vem do mais recente para o mais antigo.
 */
export function ordenarPedidos(lista: Pedido[]): Pedido[] {
  return [...lista].sort((a, b) => {
    const ea = etapaDoPedido(a);
    const eb = etapaDoPedido(b);
    if (ea !== eb) return ORDEM_ETAPA[ea] - ORDEM_ETAPA[eb];
    const dif = new Date(a.criadoEm).getTime() - new Date(b.criadoEm).getTime();
    return etapaFinal(ea) ? -dif : dif;
  });
}

/** Situação do pedido, nos filtros do topo da tela. */
export type Situacao = 'andamento' | 'concluidos' | 'cancelados' | 'todos';

export const SITUACOES: { valor: Situacao; rotulo: string; vazio: string }[] = [
  { valor: 'andamento', rotulo: 'Em andamento', vazio: 'Nenhum pedido em andamento' },
  { valor: 'concluidos', rotulo: 'Concluídos', vazio: 'Nenhum pedido concluído' },
  { valor: 'cancelados', rotulo: 'Cancelados', vazio: 'Nenhum pedido cancelado' },
  { valor: 'todos', rotulo: 'Todos', vazio: 'Nenhum pedido' },
];

export type FiltroModo = 'todos' | Pedido['modo'];

interface Filtros {
  modo: FiltroModo;
  busca: string;
}

const semAcento = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** Busca pelo número do pedido, nome ou celular do cliente. */
function confereBusca(p: Pedido, busca: string): boolean {
  const termo = semAcento(busca.replace(/^#/, ''));
  if (!termo) return true;
  const digitos = termo.replace(/\D/g, '');
  if (semAcento(p.numero).includes(termo)) return true;
  if (p.nomeCliente && semAcento(p.nomeCliente).includes(termo)) return true;
  if (digitos.length >= 3 && p.telefoneCliente?.replace(/\D/g, '').includes(digitos)) return true;
  return false;
}

/** Filtro por modo e busca: vale para todas as situações, e é a base das contagens das pílulas. */
export function filtrarModoEBusca(lista: Pedido[], filtros: Filtros): Pedido[] {
  return lista.filter((p) => (filtros.modo === 'todos' || p.modo === filtros.modo) && confereBusca(p, filtros.busca));
}

export function confereSituacao(p: Pedido, situacao: Situacao): boolean {
  if (situacao === 'todos') return true;
  const e = etapaDoPedido(p);
  if (situacao === 'concluidos') return e === 'entregue';
  if (situacao === 'cancelados') return e === 'cancelado';
  return !etapaFinal(e);
}

export function contarPorSituacao(lista: Pedido[]): Record<Situacao, number> {
  const contar = (s: Situacao) => lista.filter((p) => confereSituacao(p, s)).length;
  return {
    andamento: contar('andamento'),
    concluidos: contar('concluidos'),
    cancelados: contar('cancelados'),
    todos: lista.length,
  };
}
