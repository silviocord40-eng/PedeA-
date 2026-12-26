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

/** Aplica a máscara 000.000.000-00 enquanto a pessoa digita. */
export function mascaraCpf(valor: string): string {
  const d = valor.replace(/\D/g, '').slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/(\d{3})(\d{1,2})$/, (t, a, b) => (d.length > 9 ? `${a}-${b}` : t));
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

/** 847 → "850 m"; 3420 → "3,4 km". Mesma regra de formatarDistancia em @pedeai/shared. */
export function formatarDistancia(metros: number): string {
  if (metros < 1000) return `${Math.round(metros / 10) * 10} m`;
  const km = Math.round(metros / 100) / 10;
  return `${km.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} km`;
}

/** "2,5" (km) → 2500 metros. Devolve null se não for um número válido. */
export function lerKm(texto: string): number | null {
  const limpo = texto.replace(/km|\s/gi, '').replace(',', '.');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpo)) return null;
  return Math.round(Number(limpo) * 1000);
}

/** 2500 → "2,5", para preencher campos de km. */
export function kmParaCampo(metros: number): string {
  return String(Math.round(metros / 100) / 10).replace('.', ',');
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

/** "3.500,00" ou "3500" → 350000. Vazio, zero ou inválido → null. */
export function lerValor(texto: string): number | null {
  let t = texto.replace(/R\$|\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return null;
  const n = Math.round(Number(t) * 100);
  return n > 0 ? n : null;
}

/** Máscara DD/MM/AAAA enquanto digita. */
export function mascaraData(texto: string) {
  const n = texto.replace(/\D/g, '').slice(0, 8);
  if (n.length <= 2) return n;
  if (n.length <= 4) return `${n.slice(0, 2)}/${n.slice(2)}`;
  return `${n.slice(0, 2)}/${n.slice(2, 4)}/${n.slice(4)}`;
}

/** "09/12/2026" → "2026-12-09", ou null se a data não existe. */
export function lerData(texto: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto);
  if (!m) return null;
  const [, d, mes, a] = m;
  const data = new Date(Number(a), Number(mes) - 1, Number(d));
  if (data.getDate() !== Number(d) || data.getMonth() !== Number(mes) - 1) return null;
  return `${a}-${mes}-${d}`;
}

/** "1130" → "11:30" enquanto digita. */
export function mascaraHora(texto: string) {
  const d = texto.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** Data e hora curtas, no horário de Brasília: "26/12, 14:00". */
export const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
