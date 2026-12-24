import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

/** Uma chave por finalidade, derivada do JWT_SECRET. Trocar o JWT_SECRET invalida tudo que foi cifrado ou assinado. */
const chave = (segredo: string, finalidade: string) =>
  Buffer.from(hkdfSync('sha256', segredo, '', `pedeai:${finalidade}`, 32));

/** Cifra um segredo para guardar no banco (AES-256-GCM). */
export function cifrar(segredo: string, valor: string): string {
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chave(segredo, 'cofre'), iv);
  const dados = Buffer.concat([cifra.update(valor, 'utf8'), cifra.final()]);
  return Buffer.concat([iv, cifra.getAuthTag(), dados]).toString('base64url');
}

/** Abre o que `cifrar` guardou. Lança erro se o JWT_SECRET mudou. */
export function decifrar(segredo: string, cifrado: string): string {
  const bruto = Buffer.from(cifrado, 'base64url');
  const cifra = createDecipheriv('aes-256-gcm', chave(segredo, 'cofre'), bruto.subarray(0, 12));
  cifra.setAuthTag(bruto.subarray(12, 28));
  return Buffer.concat([cifra.update(bruto.subarray(28)), cifra.final()]).toString('utf8');
}

/** Assinatura de um valor que vai para fora e volta (ex.: o "state" do Mercado Pago). */
export const assinar = (segredo: string, finalidade: string, valor: string): string =>
  createHmac('sha256', chave(segredo, finalidade)).update(valor).digest('base64url');

export function assinaturaValida(segredo: string, finalidade: string, valor: string, assinatura: string): boolean {
  const esperada = Buffer.from(assinar(segredo, finalidade, valor));
  const recebida = Buffer.from(assinatura);
  return esperada.length === recebida.length && timingSafeEqual(esperada, recebida);
}
