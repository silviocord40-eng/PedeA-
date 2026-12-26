import {
  codigosDoProduto,
  type CodigosFiscais,
  faltaNosCodigos,
  type FormaPagamento,
  type FormaRecebimento,
  type ModoPedido,
  ratear,
} from '@pedeai/shared';
import type { DadosDaNota } from '../db/schema.js';

export interface VendaDaNota {
  forma: FormaRecebimento | null;
  modo: ModoPedido;
  formaPagamento: FormaPagamento | null;
  taxaEntregaCentavos: number;
  nomeCliente: string | null;
  cpfNota: string | null;
  enderecoEntrega: string | null;
  itens: {
    itemId: string | null;
    nome: string;
    quantidade: number;
    precoUnitarioCentavos: number;
    /** Códigos do produto no cardápio; null se ele já foi excluído. */
    codigos: Partial<CodigosFiscais> | null;
  }[];
}

export interface EntradaDaNota {
  loja: { nome: string; cnpj: string; cidade: string; uf: string };
  padrao: CodigosFiscais;
  vendas: VendaDaNota[];
  /** O que o caixa completou ou corrigiu. */
  dados: DadosDaNota;
  homologacao: boolean;
  agora: Date;
}

/** Textos que a Sefaz exige no lugar do primeiro produto e do nome do cliente em notas de teste. */
const TESTE_PRODUTO = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const TESTE_CLIENTE = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

const reais = (centavos: number) => Number((centavos / 100).toFixed(2));

/**
 * Separa um endereço no formato do Google ("Rua X, 10 - Centro, Vila Velha - ES, 29100-000"). O que não dá para saber
 * com certeza fica de fora: endereço numa nota fiscal não se adivinha, o caixa completa.
 */
export function separarEndereco(texto: string | null): DadosDaNota {
  if (!texto) return {};
  const cep = texto.match(/\b(\d{5})-?(\d{3})\b/);
  const semCep = texto.replace(/,?\s*\b\d{5}-?\d{3}\b/, '').trim();
  const completo = semCep.match(/^(.+?),\s*(\d+\w?|s\/?n)\s*(?:-\s*|,\s*)([^,]+),\s*([^,]+?)\s*-\s*([A-Z]{2})$/i);
  const [, logradouro, numero, bairro, cidade, uf] = completo ?? [];
  const rua = completo ? null : semCep.match(/^([^,]+),\s*(\d+\w?|s\/?n)\b/i);
  return Object.fromEntries(
    Object.entries({
      logradouro: (logradouro ?? rua?.[1])?.trim(),
      numero: numero ?? rua?.[2],
      bairro: bairro?.trim(),
      cidade: cidade?.trim(),
      uf: uf?.toUpperCase(),
      cep: cep ? `${cep[1]}${cep[2]}` : undefined,
    }).filter(([, v]) => v),
  );
}

/** Código da forma de pagamento na nota (tPag). */
function formaNaNota(v: VendaDaNota): string | null {
  switch (v.forma ?? null) {
    case 'dinheiro':
      return '01';
    case 'credito':
      return '03';
    case 'debito':
      return '04';
    // No caixa, a chave Pix da loja (estático).
    case 'pix':
      return '20';
    default:
      // Pago pelo app: o Pix do gateway é dinâmico.
      return v.formaPagamento === 'cartao' ? '03' : v.formaPagamento === 'pix' ? '17' : null;
  }
}

/** Monta a NFC-e no formato da Focus NFe, ou diz o que falta para ela poder ser emitida. */
export function montarNota(e: EntradaDaNota): { nota: Record<string, unknown> } | { falta: string } {
  // Brinde sai de graça: só entra na nota o que foi cobrado (os adicionais dele, se houver).
  const linhas = e.vendas.flatMap((v) => v.itens).filter((i) => i.precoUnitarioCentavos > 0);
  if (linhas.length === 0) return { falta: 'Não há produto cobrado nesta venda.' };

  const comCodigos = linhas.map((i) => ({ ...i, codigos: codigosDoProduto(i.codigos, e.padrao) }));
  const semCodigo = comCodigos.find((i) => faltaNosCodigos(i.codigos).length);
  if (semCodigo)
    return {
      falta: `Falta ${faltaNosCodigos(semCodigo.codigos).join(', ')} em "${semCodigo.nome}". Preencha no produto, em Cardápio, ou no padrão da loja.`,
    };

  const entrega = e.vendas.find((v) => v.modo === 'delivery');
  const cpf = e.dados.cpf ?? e.vendas.find((v) => v.cpfNota)?.cpfNota ?? null;
  let destinatario: Record<string, unknown> = cpf ? { cpf_destinatario: cpf } : {};
  if (entrega) {
    const lido = separarEndereco(entrega.enderecoEntrega);
    const fim = { ...lido, ...e.dados };
    const falta = (
      [
        [cpf, 'CPF'],
        [fim.logradouro, 'rua'],
        [fim.numero, 'número'],
        [fim.bairro, 'bairro'],
        [fim.cidade, 'cidade'],
        [fim.uf, 'estado'],
      ] as const
    )
      .filter(([valor]) => !valor)
      .map(([, nome]) => nome);
    if (falta.length)
      return { falta: `Na entrega, a nota precisa dos dados do cliente. Falta: ${falta.join(', ')}.` };
    destinatario = {
      cpf_destinatario: cpf,
      nome_destinatario: e.homologacao ? TESTE_CLIENTE : (entrega.nomeCliente ?? 'Consumidor').slice(0, 60),
      logradouro_destinatario: fim.logradouro!.slice(0, 60),
      numero_destinatario: fim.numero!.slice(0, 60),
      bairro_destinatario: fim.bairro!.slice(0, 60),
      municipio_destinatario: fim.cidade!.slice(0, 60),
      uf_destinatario: fim.uf,
      ...(fim.cep ? { cep_destinatario: fim.cep } : {}),
      // O entregador é da equipe da loja: ela mesma transporta.
      nome_transportador: e.loja.nome.slice(0, 60),
      cnpj_transportador: e.loja.cnpj,
    };
  }

  const taxa = e.vendas.reduce((t, v) => t + v.taxaEntregaCentavos, 0);
  const valores = comCodigos.map((i) => i.precoUnitarioCentavos * i.quantidade);
  const frete = ratear(taxa, valores);
  const pagamentos = new Map<string, number>();
  for (const v of e.vendas) {
    const valor =
      v.taxaEntregaCentavos + v.itens.reduce((t, i) => t + i.precoUnitarioCentavos * i.quantidade, 0);
    if (valor === 0) continue;
    const forma = formaNaNota(v);
    if (!forma) return { falta: 'Falta informar como o cliente pagou. Reabra a comanda e feche com a forma de pagamento.' };
    pagamentos.set(forma, (pagamentos.get(forma) ?? 0) + valor);
  }

  return {
    nota: {
      cnpj_emitente: e.loja.cnpj,
      data_emissao: horaDeBrasilia(e.agora),
      natureza_operacao: 'VENDA AO CONSUMIDOR',
      presenca_comprador: entrega ? '4' : '1',
      modalidade_frete: entrega ? '0' : '9',
      local_destino: '1',
      indicador_inscricao_estadual_destinatario: '9',
      ...destinatario,
      items: comCodigos.map((i, n) => ({
        numero_item: String(n + 1),
        codigo_produto: i.itemId ?? `ITEM${n + 1}`,
        descricao: n === 0 && e.homologacao ? TESTE_PRODUTO : i.nome.slice(0, 120),
        codigo_ncm: i.codigos.ncm,
        ...(i.codigos.cest ? { cest: i.codigos.cest } : {}),
        cfop: i.codigos.cfop,
        unidade_comercial: 'un',
        unidade_tributavel: 'un',
        quantidade_comercial: i.quantidade,
        quantidade_tributavel: i.quantidade,
        valor_unitario_comercial: reais(i.precoUnitarioCentavos),
        valor_unitario_tributavel: reais(i.precoUnitarioCentavos),
        valor_bruto: reais(valores[n]),
        ...(frete[n] ? { valor_frete: reais(frete[n]) } : {}),
        icms_origem: i.codigos.origem,
        icms_situacao_tributaria: i.codigos.csosn,
      })),
      formas_pagamento: [...pagamentos].map(([forma, valor]) => ({
        forma_pagamento: forma,
        valor_pagamento: reais(valor),
        // Cartão e Pix pela maquininha ou pelo gateway, sem ligação com o emissor.
        ...(['03', '04', '17'].includes(forma) ? { tipo_integracao: '2' } : {}),
      })),
    },
  };
}

/** AAAA-MM-DDTHH:MM:SS-03:00. A Sefaz recusa nota com mais de 5 minutos de diferença. */
function horaDeBrasilia(agora: Date): string {
  return `${new Date(agora.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 19)}-03:00`;
}
