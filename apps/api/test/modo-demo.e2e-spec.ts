import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';

async function subir(): Promise<INestApplication<App>> {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = modulo.createNestApplication();
  await app.init();
  return app;
}

describe('modo demonstração', () => {
  afterEach(() => {
    delete process.env.MODO_DEMO;
  });

  it('com MODO_DEMO=sim, o código volta na resposta e permite entrar', async () => {
    process.env.MODO_DEMO = 'sim';
    const app = await subir();
    const res = await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27933334444' }).expect(202);
    expect(res.body.codigoDemo).toMatch(/^\d{6}$/);
    await request(app.getHttpServer())
      .post('/auth/entrar')
      .send({ telefone: '27933334444', codigo: res.body.codigoDemo, nome: 'Visitante' })
      .expect(200);
    await app.close();
  });

  it('sem o modo demonstração, o código nunca aparece', async () => {
    const app = await subir();
    const res = await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27933335555' }).expect(202);
    expect(res.body.codigoDemo).toBeUndefined();
    await app.close();
  });
});
