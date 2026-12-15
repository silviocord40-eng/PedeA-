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

export type FiltroEtapa = 'andamento' | 'tudo' | EtapaPainel;
export type FiltroModo = 'todos' | Pedido['modo'];

export interface Filtros {
  etapa: FiltroEtapa;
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

/** Filtro por modo e busca: vale para todas as etapas, e é a base das contagens das pílulas. */
export function filtrarModoEBusca(lista: Pedido[], filtros: Omit<Filtros, 'etapa'>): Pedido[] {
  return lista.filter((p) => (filtros.modo === 'todos' || p.modo === filtros.modo) && confereBusca(p, filtros.busca));
}

export function confereEtapa(p: Pedido, etapa: FiltroEtapa): boolean {
  const e = etapaDoPedido(p);
  if (etapa === 'tudo') return true;
  // A visão de sempre mostra o que está andando e o que já foi entregue hoje, para o restaurante ver a entrega concluída.
  if (etapa === 'andamento') return e !== 'cancelado';
  return e === etapa;
}

export function contarPorEtapa(lista: Pedido[]): Record<FiltroEtapa, number> {
  const contagem = { andamento: 0, tudo: lista.length } as Record<FiltroEtapa, number>;
  for (const { etapa } of ETAPAS) contagem[etapa] = 0;
  for (const p of lista) {
    const e = etapaDoPedido(p);
    contagem[e] += 1;
    if (e !== 'cancelado') contagem.andamento += 1;
  }
  return contagem;
}

/** Mesmo dia, no fuso do aparelho. */
export function deHoje(iso: string, agora = new Date()): boolean {
  const d = new Date(iso);
  return d.getFullYear() === agora.getFullYear() && d.getMonth() === agora.getMonth() && d.getDate() === agora.getDate();
}
