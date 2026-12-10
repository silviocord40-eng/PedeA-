/**
 * WhatsApp da equipe do PedeAí, com DDD (ex.: 27999999999). Vem de EXPO_PUBLIC_WHATSAPP_PEDEAI;
 * sem ele, o botão do WhatsApp não aparece.
 */
const NUMERO = (process.env.EXPO_PUBLIC_WHATSAPP_PEDEAI ?? '').replace(/\D/g, '');

const MENSAGEM = 'Olá, equipe PedeAí! Preciso de ajuda.';

/** Link do wa.me para falar com a equipe, ou null se o número não foi configurado. */
export function linkWhatsAppPedeAi(): string | null {
  if (NUMERO.length < 10) return null;
  const internacional = NUMERO.startsWith('55') && NUMERO.length > 11 ? NUMERO : `55${NUMERO}`;
  return `https://wa.me/${internacional}?text=${encodeURIComponent(MENSAGEM)}`;
}
