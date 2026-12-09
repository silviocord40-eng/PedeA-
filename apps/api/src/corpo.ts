import type { NestExpressApplication } from '@nestjs/platform-express';

/** Fotos chegam em base64 no corpo (até 1 MB de imagem, ~1,4 MB em base64). */
export function configurarCorpo(app: NestExpressApplication) {
  app.useBodyParser('json', { limit: '2mb' });
}
