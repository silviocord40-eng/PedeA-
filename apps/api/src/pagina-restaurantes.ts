import { normalizarTelefone } from '@pedeai/shared';

/** Endereço da página de divulgação para restaurantes. O HTML e as imagens ficam em apps/app/public/para-restaurantes. */
export const CAMINHO_PAGINA_RESTAURANTES = '/para-restaurantes';

/**
 * Completa o HTML da página com o que só o servidor sabe: o WhatsApp da equipe do PedeAí
 * (sem ele, os botões de WhatsApp não aparecem) e o endereço completo da imagem que o
 * WhatsApp e o Instagram mostram ao compartilhar o link.
 */
export function montarPaginaRestaurantes(html: string, dados: { whatsapp?: string; appUrl: string }): string {
  const whatsapp = normalizarTelefone(dados.whatsapp ?? '')?.replace(/\D/g, '') ?? '';
  const imagem = `${dados.appUrl}${CAMINHO_PAGINA_RESTAURANTES}/compartilhar.jpg`
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
  return html
    .replace('name="pedeai-whatsapp" content=""', () => `name="pedeai-whatsapp" content="${whatsapp}"`)
    .replace('property="og:image" content="compartilhar.jpg"', () => `property="og:image" content="${imagem}"`);
}
