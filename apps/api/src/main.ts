import { existsSync } from 'node:fs';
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
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
      res.sendFile(join(pastaApp, 'index.html'));
    });
  }

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
