import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { configurarCorpo } from './corpo.js';

// Lê o arquivo .env da pasta da API, se existir (veja .env.example).
if (existsSync('.env')) process.loadEnvFile('.env');

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.enableCors();
  configurarCorpo(app);
  app.enableShutdownHooks();

  // Publicação num serviço só (ex.: Render): a API fica em /api e o app web nas outras rotas.
  const pastaApp = process.env.SERVIR_APP ? resolve(process.env.SERVIR_APP) : null;
  if (pastaApp && existsSync(join(pastaApp, 'index.html'))) {
    app.setGlobalPrefix('api');
    app.useStaticAssets(pastaApp, { index: false, maxAge: '1h' });
    const indexHtml = readFileSync(join(pastaApp, 'index.html'), 'utf8');
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      // No link de pedidos (/r/<slug>), o celular já encontra o manifesto e o ícone para criar o atalho.
      const slug = req.path.match(/^\/r\/([a-z0-9-]{3,40})\/?$/i)?.[1]?.toLowerCase();
      if (!slug) return res.sendFile(join(pastaApp, 'index.html'));
      const base = `/api/lojas/link/${slug}`;
      res
        .type('html')
        .send(
          indexHtml.replace(
            '</head>',
            `<link rel="manifest" href="${base}/manifest.webmanifest" />` +
              `<link rel="apple-touch-icon" href="${base}/icone-192.png" />` +
              '<meta name="mobile-web-app-capable" content="yes" />' +
              '<meta name="apple-mobile-web-app-capable" content="yes" />' +
              '<meta name="theme-color" content="#EA580C" /></head>',
          ),
        );
    });
  }

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
