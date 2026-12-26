/**
 * Códigos de imposto de um produto na NFC-e (nota fiscal do consumidor). Quem define é o contador da loja: o PedeAí só
 * confere o formato. Por enquanto, só para lojas do Simples Nacional ou MEI (CSOSN).
 */
export interface CodigosFiscais {
  /** Classificação do produto: 8 dígitos. */
  ncm: string | null;
  /** Tipo da operação: 4 dígitos, começando com 5 (venda dentro do estado). */
  cfop: string | null;
  /** Situação do ICMS no Simples Nacional. */
  csosn: string | null;
  /** Só para produto com substituição tributária: 7 dígitos. */
  cest: string | null;
  /** Origem da mercadoria: 0 (nacional) a 8. */
  origem: string | null;
}

export const CAMPOS_FISCAIS = ['ncm', 'cfop', 'csosn', 'cest', 'origem'] as const;

/** CSOSN que não pedem cálculo de ICMS na nota. 500 = imposto já recolhido por substituição tributária. */
export const CSOSN_ACEITOS = ['102', '103', '300', '400', '500'] as const;

const FORMATO: Record<keyof CodigosFiscais, { regra: RegExp; erro: string }> = {
  ncm: { regra: /^\d{8}$/, erro: 'O NCM tem 8 números.' },
  cfop: { regra: /^5\d{3}$/, erro: 'O CFOP tem 4 números e começa com 5 (venda dentro do estado).' },
  csosn: { regra: /^(102|103|300|400|500)$/, erro: `O CSOSN deve ser um destes: ${CSOSN_ACEITOS.join(', ')}.` },
  cest: { regra: /^\d{7}$/, erro: 'O CEST tem 7 números.' },
  origem: { regra: /^[0-8]$/, erro: 'A origem é um número de 0 a 8.' },
};

/** Só os números do código ("2106.90.90" → "21069090"). Lança erro com a mensagem para a tela se o formato não vale. */
export function lerCodigoFiscal(campo: keyof CodigosFiscais, valor: string): string {
  const limpo = valor.replace(/[.\s/-]/g, '');
  if (!FORMATO[campo].regra.test(limpo)) throw new CodigoFiscalInvalidoError(FORMATO[campo].erro);
  return limpo;
}

export class CodigoFiscalInvalidoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'CodigoFiscalInvalidoError';
  }
}

/** Os códigos do produto; o que ele não tem vem do padrão da loja. */
export function codigosDoProduto(produto: Partial<CodigosFiscais> | null, padrao: CodigosFiscais): CodigosFiscais {
  const csosn = produto?.csosn ?? padrao.csosn;
  return {
    ncm: produto?.ncm ?? padrao.ncm,
    cfop: produto?.cfop ?? padrao.cfop,
    csosn,
    // O CEST é de cada produto: com NCM próprio, o do padrão não serve.
    cest: produto?.cest ?? (produto?.ncm ? null : padrao.cest),
    origem: produto?.origem ?? padrao.origem ?? '0',
  };
}

/** O que falta para o produto entrar numa nota. */
export function faltaNosCodigos(c: CodigosFiscais): string[] {
  const falta: string[] = [];
  if (!c.ncm) falta.push('NCM');
  if (!c.cfop) falta.push('CFOP');
  if (!c.csosn) falta.push('CSOSN');
  if (c.csosn === '500' && !c.cest) falta.push('CEST');
  return falta;
}

/** Divide um valor entre as linhas, na proporção de cada uma, sem perder nem sobrar centavo. */
export function ratear(totalCentavos: number, pesos: number[]): number[] {
  const soma = pesos.reduce((t, p) => t + p, 0);
  if (soma <= 0) return pesos.map(() => 0);
  let acumulado = 0;
  let dado = 0;
  return pesos.map((p) => {
    acumulado += p;
    const ate = Math.round((totalCentavos * acumulado) / soma);
    const parte = ate - dado;
    dado = ate;
    return parte;
  });
}
