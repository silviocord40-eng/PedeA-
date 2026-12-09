import { BadRequestException } from '@nestjs/common';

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
  const linhas = solicitados.map((s): LinhaPrecificada => {
    const item = porId.get(s.itemId);
    if (!item) throw new BadRequestException('Um dos itens não existe mais no cardápio. Atualize o cardápio.');
    if (!item.disponivel) throw new BadRequestException(`"${item.nome}" acabou. Remova do pedido para continuar.`);
    if (!Number.isInteger(s.quantidade) || s.quantidade < 1 || s.quantidade > MAX_QUANTIDADE) {
      throw new BadRequestException(`Quantidade inválida para "${item.nome}".`);
    }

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
