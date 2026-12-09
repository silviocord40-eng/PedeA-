import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';

class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

describe('atalho do link de pedidos na tela inicial do celular', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  async function entrar(celular: string, nome: string): Promise<string> {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    const res = await http()
      .post('/auth/entrar')
      .send({ telefone: celular, codigo: sms.ultimo.get(`+55${celular}`), nome })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function loja(celular: string, nome: string, cnpj: string) {
    const dono = await entrar(celular, 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome, cnpj, telefone: celular, endereco: 'Rua A, 1' })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    return { dono, id: r.body.id as string, slug: r.body.slug as string };
  }

  it('cada restaurante tem manifesto e ícones para o atalho', async () => {
    const { slug } = await loja('27955550021', 'Restaurante Sabor da Ilha Capixaba', '11.222.333/0001-81');
    const m = await http().get(`/lojas/link/${slug}/manifest.webmanifest`).expect(200);
    expect(m.headers['content-type']).toMatch(/application\/manifest\+json/);
    expect(m.body.name).toBe('Restaurante Sabor da Ilha Capixaba');
    expect(m.body.short_name).toBe('Restaurante Sabor da');
    expect(m.body.start_url).toMatch(new RegExp(`/r/${slug}$`));
    expect(m.body.display).toBe('standalone');
    expect(m.body.icons.map((i: { sizes: string }) => i.sizes)).toEqual(['192x192', '512x512']);

    for (const t of [192, 512]) {
      const ic = await http()
        .get(`/lojas/link/${slug}/icone-${t}.png`)
        .buffer(true)
        .parse((res, cb) => {
          const partes: Buffer[] = [];
          res.on('data', (c: Buffer) => partes.push(c));
          res.on('end', () => cb(null, Buffer.concat(partes)));
        })
        .expect(200);
      expect(ic.headers['content-type']).toBe('image/png');
      // Largura e altura ficam no cabeçalho IHDR do PNG.
      expect((ic.body as Buffer).readUInt32BE(16)).toBe(t);
      expect((ic.body as Buffer).readUInt32BE(20)).toBe(t);
    }
    await http().get(`/lojas/link/${slug}/icone-100.png`).expect(404);
    await http().get('/lojas/link/nao-existe/manifest.webmanifest').expect(404);
  });
});
