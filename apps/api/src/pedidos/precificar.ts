import { BadRequestException } from '@nestjs/common';
import { esgotado } from '@pedeai/shared';

/** O que o cliente pediu de um item. */
export interface ItemSolicitado {
  itemId: string;
  quantidade: number;
  adicionais: string[];
  observacao?: string;
}

/** Item do cardápio como está no banco, com seus grupos de adicionais. */
export interface ItemDoCardapio {
  id: string;
  nome: string;
  precoCentavos: number;
  custoCentavos?: number | null;
  disponivel: boolean;
  /** Unidades em estoque; null ou ausente = sem controle. */
  estoque?: number | null;
  grupos: {
    id: string;
    nome: string;
    minimo: number;
    maximo: number;
    adicionais: { id: string; nome: string; precoCentavos: number }[];
  }[];
}

export interface LinhaPrecificada {
  itemId: string;
  nome: string;
  precoUnitarioCentavos: number;
  custoUnitarioCentavos: number | null;
  quantidade: number;
  adicionaisTexto: string | null;
  observacao: string | null;
}

/** Mensagem de quando o pedido leva mais unidades do que há em estoque. */
export function faltaEstoque(nome: string, restam: number): string {
  if (restam <= 0) return `"${nome}" acabou. Remova do pedido para continuar.`;
  return restam === 1
    ? `Só resta 1 unidade de "${nome}". Diminua a quantidade para continuar.`
    : `Só restam ${restam} unidades de "${nome}". Diminua a quantidade para continuar.`;
}

export const MAX_QUANTIDADE = 50;
export const MAX_LINHAS = 50;

/**
 * Calcula o preço do pedido a partir do cardápio do banco, nunca do que o app mandou.
 * Confere disponibilidade, adicionais válidos e mínimo/máximo de cada grupo.
 */
export function precificar(
  solicitados: ItemSolicitado[],
  cardapio: ItemDoCardapio[],
): { linhas: LinhaPrecificada[]; subtotalCentavos: number } {
  if (solicitados.length === 0) throw new BadRequestException('O pedido está vazio.');
  if (solicitados.length > MAX_LINHAS) throw new BadRequestException('Pedido com itens demais.');

  const porId = new Map(cardapio.map((i) => [i.id, i]));
  // O mesmo produto pode vir em mais de uma linha (com adicionais diferentes): o estoque vale para a soma.
  const pedidas = new Map<string, number>();
  for (const s of solicitados) pedidas.set(s.itemId, (pedidas.get(s.itemId) ?? 0) + s.quantidade);
  const linhas = solicitados.map((s): LinhaPrecificada => {
    const item = porId.get(s.itemId);
    if (!item) throw new BadRequestException('Um dos itens não existe mais no cardápio. Atualize o cardápio.');
    if (!item.disponivel || esgotado(item)) throw new BadRequestException(`"${item.nome}" acabou. Remova do pedido para continuar.`);
    if (!Number.isInteger(s.quantidade) || s.quantidade < 1 || s.quantidade > MAX_QUANTIDADE) {
      throw new BadRequestException(`Quantidade inválida para "${item.nome}".`);
    }
    if (item.estoque != null && pedidas.get(item.id)! > item.estoque)
      throw new BadRequestException(faltaEstoque(item.nome, item.estoque));

    const escolhidos = new Set(s.adicionais);
    if (escolhidos.size !== s.adicionais.length) {
      throw new BadRequestException(`Adicional repetido em "${item.nome}".`);
    }
    const nomes: string[] = [];
    let extras = 0;
    let reconhecidos = 0;
    for (const grupo of item.grupos) {
      const doGrupo = grupo.adicionais.filter((a) => escolhidos.has(a.id));
      if (doGrupo.length < grupo.minimo || doGrupo.length > grupo.maximo) {
        const regra =
          grupo.minimo === grupo.maximo
            ? `escolha ${grupo.minimo}`
            : grupo.minimo > 0
              ? `escolha de ${grupo.minimo} a ${grupo.maximo}`
              : `escolha até ${grupo.maximo}`;
        throw new BadRequestException(`"${item.nome}", ${grupo.nome}: ${regra}.`);
      }
      for (const a of doGrupo) {
        nomes.push(a.nome);
        extras += a.precoCentavos;
      }
      reconhecidos += doGrupo.length;
    }
    if (reconhecidos !== escolhidos.size) {
      throw new BadRequestException(`Adicional inválido em "${item.nome}". Atualize o cardápio.`);
    }

    return {
      itemId: item.id,
      nome: item.nome,
      precoUnitarioCentavos: item.precoCentavos + extras,
      custoUnitarioCentavos: item.custoCentavos ?? null,
      quantidade: s.quantidade,
      adicionaisTexto: nomes.length ? nomes.join(', ') : null,
      observacao: s.observacao?.trim() || null,
    };
  });

  const subtotalCentavos = linhas.reduce((t, l) => t + l.precoUnitarioCentavos * l.quantidade, 0);
  return { linhas, subtotalCentavos };
}

export type LinhaComBrinde = LinhaPrecificada & { brinde: boolean };

/**
 * Programa de fidelidade: usa os brindes que o cliente tem para dar de graça unidades do pedido.
 * A unidade brinde vai numa linha separada, só com o preço dos adicionais; o resto segue pago.
 * @param disponiveis brindes do cliente por item (itemId → quantos)
 */
export function aplicarBrindes(
  linhas: LinhaPrecificada[],
  cardapio: Pick<ItemDoCardapio, 'id' | 'precoCentavos'>[],
  disponiveis: Map<string, number>,
): { linhas: LinhaComBrinde[]; subtotalCentavos: number; brindes: number } {
  const restantes = new Map(disponiveis);
  const precoBase = new Map(cardapio.map((i) => [i.id, i.precoCentavos]));
  const saida: LinhaComBrinde[] = [];
  let brindes = 0;
  for (const l of linhas) {
    const gratis = Math.min(restantes.get(l.itemId) ?? 0, l.quantidade);
    if (gratis > 0) {
      restantes.set(l.itemId, (restantes.get(l.itemId) ?? 0) - gratis);
      brindes += gratis;
      const extras = Math.max(0, l.precoUnitarioCentavos - (precoBase.get(l.itemId) ?? l.precoUnitarioCentavos));
      if (l.quantidade > gratis) saida.push({ ...l, quantidade: l.quantidade - gratis, brinde: false });
      saida.push({
        ...l,
        quantidade: gratis,
        precoUnitarioCentavos: extras,
        brinde: true,
      });
    } else {
      saida.push({ ...l, brinde: false });
    }
  }
  const subtotalCentavos = saida.reduce((t, l) => t + l.precoUnitarioCentavos * l.quantidade, 0);
  return { linhas: saida, subtotalCentavos, brindes };
}
