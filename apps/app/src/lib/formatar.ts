/** Aplica a máscara (27) 99999-9999 enquanto a pessoa digita. */
export function mascaraCelular(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Telefone fixo ou celular: (27) 3333-4444 ou (27) 99999-9999. */
export function mascaraTelefone(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  if (d.length < 11) {
    if (d.length <= 2) return d.length ? `(${d}` : '';
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return mascaraCelular(d);
}

/** Aplica a máscara 00.000.000/0000-00 enquanto a pessoa digita. */
export function mascaraCnpj(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR');
}

export function formatarPreco(centavos: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100);
}

/** "25,90" → 2590. Mesma regra de lerPreco em @pedeai/shared. */
export function lerPreco(texto: string): number | null {
  const limpo = texto.replace(/R\$|\s/g, '');
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(limpo)) return null;
  const [reais, centavos = ''] = limpo.replace(',', '.').split('.');
  return Number(reais) * 100 + Number(centavos.padEnd(2, '0'));
}

/** 2590 → "25,90", para preencher campos de preço. */
export function precoParaCampo(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',');
}

/** "Moqueca da Praia!" -> "moqueca-da-praia" (o mesmo formato do link na API). */
export function gerarSlug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/g, '')
    .slice(0, 40);
}
