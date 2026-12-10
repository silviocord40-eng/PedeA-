/**
 * Normaliza um celular brasileiro para o formato E.164 (+55DDDNNNNNNNNN).
 * Aceita com ou sem +55, espaços, parênteses e traços. Devolve null se não for um celular válido.
 */
export function normalizarTelefone(entrada: string): string | null {
  let digitos = entrada.replace(/\D/g, '');
  if (digitos.length === 13 && digitos.startsWith('55')) digitos = digitos.slice(2);
  if (digitos.length !== 11) return null;
  const ddd = Number(digitos.slice(0, 2));
  if (ddd < 11 || ddd > 99) return null;
  if (digitos[2] !== '9') return null;
  return `+55${digitos}`;
}

/** Devolve só os 14 dígitos do CNPJ, ou null se os dígitos verificadores não conferirem. */
export function normalizarCnpj(entrada: string): string | null {
  const cnpj = entrada.replace(/\D/g, '');
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return null;

  const digito = (base: string): number => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = base.split('').reduce((acc, d, i) => acc + Number(d) * (pesos.at(i) ?? 0), 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  const d1 = digito(cnpj.slice(0, 12));
  const d2 = digito(cnpj.slice(0, 12) + d1);
  return cnpj.endsWith(`${d1}${d2}`) ? cnpj : null;
}

export function formatarCnpj(cnpj: string): string {
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

/** Devolve só os 11 dígitos do CPF, ou null se os dígitos verificadores não conferirem. */
export function normalizarCpf(entrada: string): string | null {
  const cpf = entrada.replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return null;
  const digito = (base: string): number => {
    const soma = base.split('').reduce((acc, d, i) => acc + Number(d) * (base.length + 1 - i), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = digito(cpf.slice(0, 9));
  const d2 = digito(cpf.slice(0, 9) + d1);
  return cpf.endsWith(`${d1}${d2}`) ? cpf : null;
}

export function formatarCpf(cpf: string): string {
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}

/** CPF (11 dígitos) ou CNPJ (14 dígitos) válido, só com os dígitos; null se não for nenhum dos dois. */
export function normalizarCpfCnpj(entrada: string): string | null {
  return normalizarCpf(entrada) ?? normalizarCnpj(entrada);
}

/** Converte "25,90", "25.90", "R$ 25" etc. em centavos. Devolve null se não for um preço válido. */
export function lerPreco(texto: string): number | null {
  const limpo = texto.replace(/R\$|\s/g, '');
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(limpo)) return null;
  const [reais, centavos = ''] = limpo.replace(',', '.').split('.');
  return Number(reais) * 100 + Number(centavos.padEnd(2, '0'));
}
