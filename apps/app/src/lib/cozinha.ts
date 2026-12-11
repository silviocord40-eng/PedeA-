import type { Pedido, StatusPedido } from "@/lib/api";

/**
 * Painel da cozinha: a fila do que preparar, organizada em três colunas.
 * - Chegando: pedidos que o restaurante ainda não aceitou (a cozinha já vê, para se adiantar).
 * - A preparar: aceitos, esperando alguém começar.
 * - No fogo: em preparo.
 * - Prontos: esperando o garçom servir, o entregador sair ou o cliente retirar.
 */
export type ColunaCozinha = "a_preparar" | "em_preparo" | "pronto";

export const COLUNAS: { coluna: ColunaCozinha; rotulo: string }[] = [
  { coluna: "a_preparar", rotulo: "A preparar" },
  { coluna: "em_preparo", rotulo: "No fogo" },
  { coluna: "pronto", rotulo: "Prontos" },
];

const COLUNA_DO_STATUS: Partial<Record<StatusPedido, ColunaCozinha>> = {
  aceito: "a_preparar",
  em_preparo: "em_preparo",
  pronto: "pronto",
};

export const colunaDoPedido = (p: Pedido): ColunaCozinha | null =>
  COLUNA_DO_STATUS[p.status] ?? null;

/** Ainda não aceito pelo restaurante (pago pelo app, ou a pagar na mesa, na entrega ou na retirada). */
export const chegando = (p: Pedido) =>
  p.status === "pago" || p.status === "recebido";

/** O botão de cada pedido no painel da cozinha. */
export function passoDaCozinha(
  p: Pedido,
): { status: StatusPedido; titulo: string } | null {
  if (p.status === "aceito")
    return { status: "em_preparo", titulo: "Começar preparo" };
  if (p.status === "em_preparo") return { status: "pronto", titulo: "Pronto!" };
  return null;
}

/** Do mais antigo para o mais novo: quem espera há mais tempo vem primeiro. */
export function filaDaCozinha(
  lista: Pedido[],
): Record<ColunaCozinha, Pedido[]> {
  const fila: Record<ColunaCozinha, Pedido[]> = {
    a_preparar: [],
    em_preparo: [],
    pronto: [],
  };
  const ordenada = [...lista].sort(
    (a, b) => new Date(a.criadoEm).getTime() - new Date(b.criadoEm).getTime(),
  );
  for (const p of ordenada) {
    const c = colunaDoPedido(p);
    if (c) fila[c].push(p);
  }
  return fila;
}

/**
 * Tempo de espera do cliente, desde que o pedido entrou: normal, atenção (a partir de `atencao` minutos)
 * ou atrasado (a partir de `atraso` minutos).
 */
export type Urgencia = "normal" | "atencao" | "atrasado";

export const MINUTOS_PADRAO = { atencao: 15, atraso: 25 };

export function minutosDesde(iso: string, agora: number = Date.now()): number {
  return Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000));
}

export function urgencia(minutos: number, limites = MINUTOS_PADRAO): Urgencia {
  if (minutos >= limites.atraso) return "atrasado";
  if (minutos >= limites.atencao) return "atencao";
  return "normal";
}

/** "agora", "8 min", "1h05". */
export function duracao(minutos: number): string {
  if (minutos < 1) return "agora";
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  return `${h}h${String(minutos % 60).padStart(2, "0")}`;
}

/**
 * Resumo de produção: quanto fazer de cada produto, somando todos os pedidos a preparar e no fogo.
 * O mesmo produto com adicionais diferentes conta separado ("X-Burguer (bacon)" ≠ "X-Burguer").
 */
export function resumoProducao(
  lista: Pedido[],
): { nome: string; quantidade: number; pedidos: number }[] {
  const soma = new Map<
    string,
    { nome: string; quantidade: number; pedidos: Set<string> }
  >();
  for (const p of lista) {
    if (p.status !== "aceito" && p.status !== "em_preparo") continue;
    for (const i of p.itens) {
      const nome = i.adicionais ? `${i.nome} (${i.adicionais})` : i.nome;
      const atual = soma.get(nome) ?? {
        nome,
        quantidade: 0,
        pedidos: new Set<string>(),
      };
      atual.quantidade += i.quantidade;
      atual.pedidos.add(p.id);
      soma.set(nome, atual);
    }
  }
  return [...soma.values()]
    .map((s) => ({
      nome: s.nome,
      quantidade: s.quantidade,
      pedidos: s.pedidos.size,
    }))
    .sort(
      (a, b) => b.quantidade - a.quantidade || a.nome.localeCompare(b.nome),
    );
}

/** Como o pedido sai da cozinha: "Mesa 12 · Bia", "Delivery · João", "Retirada · Ana". */
export function destino(p: Pedido): string {
  const nome = p.nomeCliente?.split(" ")[0];
  const base =
    p.modo === "mesa"
      ? p.mesaNumero
        ? `Mesa ${p.mesaNumero}`
        : "Mesa"
      : p.modo === "retirada"
        ? "Retirada"
        : "Delivery";
  return nome ? `${base} · ${nome}` : base;
}

/** O que acontece depois de pronto, conforme o modo. */
export function esperaDoPronto(p: Pedido): string {
  if (p.modo === "mesa") return "Esperando o garçom servir";
  if (p.modo === "retirada") return "Esperando o cliente retirar";
  return "Esperando o entregador";
}
