import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { configurarCorpo } from '../src/corpo.js';

class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

// Menor JPEG válido o bastante para conferir a assinatura (FF D8 ... FF D9).
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1), Buffer.from([0xff, 0xd9])]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 2)]);
const dataUrl = (tipo: string, b: Buffer) => `data:${tipo};base64,${b.toString('base64')}`;

describe('fotos: logomarca, foto do restaurante, produtos e entregadores', () => {
  let app: NestExpressApplication;
  let sms: SmsDeTeste;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .compile();
    app = modulo.createNestApplication<NestExpressApplication>({ bodyParser: false });
    configurarCorpo(app);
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

  const enviar = (auth: string, url: string) =>
    http().post('/imagens').set('Authorization', auth).send({ dataUrl: url });

  it('envia, serve com cache e valida o arquivo', async () => {
    await http()
      .post('/imagens')
      .send({ dataUrl: dataUrl('image/jpeg', JPEG) })
      .expect(401);
    const dono = await entrar('27922220001', 'Dono');

    const r = await enviar(dono, dataUrl('image/jpeg', JPEG)).expect(201);
    expect(r.body.url).toMatch(/^\/imagens\/[0-9a-f-]{36}$/);
    const img = await http().get(r.body.url).expect(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(Buffer.compare(img.body as Buffer, JPEG)).toBe(0);

    await enviar(dono, dataUrl('image/png', PNG)).expect(201);
    // Foto grande (até 1 MB) passa pelo limite do corpo.
    const grande = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(900 * 1024, 3)]);
    await enviar(dono, dataUrl('image/jpeg', grande)).expect(201);

    await enviar(dono, dataUrl('image/jpeg', Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(1100 * 1024)]))).expect(
      400,
    );
    await enviar(dono, dataUrl('image/gif', JPEG)).expect(400);
    await enviar(dono, dataUrl('image/png', JPEG)).expect(400); // diz que é PNG, mas é JPEG
    await enviar(dono, dataUrl('image/jpeg', Buffer.from('<svg onload=alert(1)>'))).expect(400);
    await enviar(dono, 'https://exemplo.com/x.jpg').expect(400);
    await http().get('/imagens/nao-existe').expect(404);
    await http().get('/imagens/00000000-0000-0000-0000-000000000000').expect(404);
  });

  it('logomarca e foto no cadastro da loja, foto do produto e do entregador', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27922220002', 'Dono');
    const logo = (await enviar(dono, dataUrl('image/png', PNG)).expect(201)).body.url as string;
    const capa = (await enviar(dono, dataUrl('image/jpeg', JPEG)).expect(201)).body.url as string;

    await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Moqueca',
        cnpj: '11.222.333/0001-81',
        telefone: '27922220002',
        endereco: 'Rua A, 1',
        logoUrl: 'javascript:alert(1)',
      })
      .expect(400);
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Moqueca',
        cnpj: '11.222.333/0001-81',
        telefone: '27922220002',
        endereco: 'Rua A, 1',
        logoUrl: logo,
      })
      .expect(201);
    expect(loja.body).toMatchObject({ logoUrl: logo, fotoUrl: null });
    await http().post(`/admin/restaurantes/${loja.body.id}/aprovar`).set('Authorization', admin).expect(200);

    // Troca a foto pelo painel e confere o que o cliente vê.
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ fotoUrl: capa, aberto: true })
      .expect(200);
    const pagina = await http().get(`/lojas/${loja.body.id}/cardapio`).expect(200);
    expect(pagina.body.restaurante).toMatchObject({ logoUrl: logo, fotoUrl: capa });

    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', precoCentavos: 8990, fotoUrl: capa })
      .expect(201);
    expect(item.body.fotoUrl).toBe(capa);
    await http()
      .patch(`/restaurantes/meu/itens/${item.body.id}`)
      .set('Authorization', dono)
      .send({ fotoUrl: '/imagens/../../etc/passwd' })
      .expect(400);
    const cardapio = await http().get(`/lojas/${loja.body.id}/cardapio`).expect(200);
    expect(JSON.stringify(cardapio.body)).toContain(capa);

    const e = await http()
      .post('/restaurantes/meu/entregadores')
      .set('Authorization', dono)
      .send({ nome: 'João', telefone: '27933330000', marcaMoto: 'Honda', modeloMoto: 'CG 160', fotoUrl: logo })
      .expect(201);
    expect(e.body.fotoUrl).toBe(logo);
    const sem = await http()
      .patch(`/restaurantes/meu/entregadores/${e.body.id}`)
      .set('Authorization', dono)
      .send({ fotoUrl: null })
      .expect(200);
    expect(sem.body.fotoUrl).toBeNull();

    // Apagar a logomarca.
    const r = await http().patch('/restaurantes/meu').set('Authorization', dono).send({ logoUrl: null }).expect(200);
    expect(r.body.logoUrl).toBeNull();
  });
});
