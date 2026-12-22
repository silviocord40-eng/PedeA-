import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { montarPaginaRestaurantes } from './pagina-restaurantes.js';

describe('página para restaurantes', () => {
  const html = readFileSync(join(import.meta.dirname, '../../app/public/para-restaurantes/index.html'), 'utf8');

  it('coloca o WhatsApp da equipe e o endereço completo da imagem de compartilhamento', () => {
    const pagina = montarPaginaRestaurantes(html, {
      whatsapp: '(27) 99999-9999',
      appUrl: 'https://pedeai.exemplo',
    });
    expect(pagina).toContain('name="pedeai-whatsapp" content="5527999999999"');
    expect(pagina).toContain('content="https://pedeai.exemplo/para-restaurantes/compartilhar.jpg"');
  });

  it('sem WhatsApp (ou com um inválido), deixa vazio para os botões não aparecerem', () => {
    for (const whatsapp of [undefined, '', '123']) {
      expect(montarPaginaRestaurantes(html, { whatsapp, appUrl: 'https://x' })).toContain(
        'name="pedeai-whatsapp" content=""',
      );
    }
  });
});
