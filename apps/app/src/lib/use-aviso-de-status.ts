import { useEffect, useRef } from 'react';

import type { Pedido, StatusPedido } from '@/lib/api';
import { avisar } from '@/lib/avisar';
import { pushAtivo } from '@/lib/notificacoes';

type Resumo = Pick<Pedido, 'id' | 'numero' | 'status' | 'modo'>;

/** O que o cliente lê quando o pedido muda (os mesmos avisos do push, para quem está no navegador). */
export function textoDoStatus(p: Resumo, status: StatusPedido = p.status): string | null {
  const n = p.numero;
  switch (status) {
    case 'pago':
      return `Pagamento confirmado! O pedido #${n} já foi para a cozinha do restaurante.`;
    case 'aceito':
      return `O restaurante aceitou o pedido #${n}.`;
    case 'em_preparo':
      return `O pedido #${n} está em preparo.`;
    case 'pronto':
      if (p.modo === 'retirada') return `O pedido #${n} está pronto. Pode vir retirar na loja!`;
      if (p.modo === 'mesa') return `O pedido #${n} está pronto e já vai para a sua mesa.`;
      return `O pedido #${n} está pronto e logo sai para entrega.`;
    case 'em_rota':
      return `O pedido #${n} saiu para entrega. Acompanhe no mapa.`;
    case 'entregue':
      return p.modo === 'retirada' ? `Pedido #${n} retirado. Bom apetite!` : `Pedido #${n} entregue. Bom apetite!`;
    case 'servido':
      return `O pedido #${n} foi servido. Bom apetite!`;
    case 'recusado':
      return `O restaurante não pôde aceitar o pedido #${n}.`;
    case 'cancelado':
      return `O pedido #${n} foi cancelado.`;
    default:
      return null;
  }
}

/**
 * Avisa o cliente quando um pedido que está na tela muda de status: notificação do navegador e som na web,
 * vibração no celular. No app instalado com push, o push já avisa (a não ser em `semPush`, como na mesa,
 * onde o cliente não tem conta e não recebe push).
 */
export function useAvisoDeStatus(pedidos: Resumo[] | null | undefined, opcoes: { semPush?: boolean } = {}) {
  const anteriores = useRef<Map<string, StatusPedido> | null>(null);
  const semPush = !!opcoes.semPush;
  useEffect(() => {
    if (!pedidos) return;
    const antes = anteriores.current;
    anteriores.current = new Map(pedidos.map((p) => [p.id, p.status]));
    if (!antes || (!semPush && pushAtivo())) return;
    for (const p of pedidos) {
      const era = antes.get(p.id);
      if (!era || era === p.status) continue;
      // O pedido pago vai sozinho para a cozinha logo depois do pagamento: um aviso só, o de pagamento confirmado.
      if (era === 'pago' && p.status === 'aceito') continue;
      const texto = textoDoStatus(p, era === 'aguardando_pagamento' && p.status === 'aceito' ? 'pago' : p.status);
      if (texto) avisar('PedeAí', texto, { som: true });
    }
  }, [pedidos, semPush]);
}
