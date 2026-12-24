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

describe('link do restaurante, retirada na loja e tempo de entrega', () => {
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
    return { dono, id: r.body.id as string, slug: r.body.slug as string };
  }

  it('cada restaurante ganha um link único, com QR Code', async () => {
    const a = await loja('27955550001', 'Moqueca da Praia!', '11.222.333/0001-81');
    const b = await loja('27955550002', 'Moqueca da Práia', '11.444.777/0001-61');
    expect(a.slug).toBe('moqueca-da-praia');
    expect(b.slug).toBe('moqueca-da-praia-2');
    const link = await http().get('/restaurantes/meu/link').set('Authorization', a.dono).expect(200);
    expect(link.body.link).toMatch(/\/r\/moqueca-da-praia$/);
    expect(link.body.qrCodePng).toMatch(/^data:image\/png;base64,/);
    // Ainda não aprovado: o link não abre o cardápio.
    await http().get('/lojas/link/moqueca-da-praia').expect(404);
    await http().get('/lojas/link/nao-existe').expect(404);
  });

  it('o dono escolhe o link no cadastro e pode trocar depois', async () => {
    const a = await loja('27955550001', 'Moqueca da Praia', '11.222.333/0001-81');
    const dono = await entrar('27955550009', 'Outro dono');
    const livre = (link: string) =>
      http().get('/restaurantes/link-disponivel').query({ link }).set('Authorization', dono).expect(200);
    expect((await livre('Pastel do Zé')).body).toEqual({ slug: 'pastel-do-ze', disponivel: true });
    expect((await livre('moqueca-da-praia')).body).toMatchObject({
      disponivel: false,
      sugestao: 'moqueca-da-praia-2',
    });
    expect((await livre('x')).body.disponivel).toBe(false);

    const cadastrar = (slug: string) =>
      http()
        .post('/restaurantes')
        .set('Authorization', dono)
        .send({ nome: 'Pastel', cnpj: '11.444.777/0001-61', telefone: '27955550009', endereco: 'Rua B', slug });
    await cadastrar('moqueca-da-praia').expect(409);
    const r = await cadastrar('Pastel do Zé').expect(201);
    expect(r.body.slug).toBe('pastel-do-ze');

    await http().patch('/restaurantes/meu').set('Authorization', a.dono).send({ slug: 'pastel-do-ze' }).expect(409);
    const novo = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', a.dono)
      .send({ slug: 'moqueca-vv' })
      .expect(200);
    expect(novo.body.slug).toBe('moqueca-vv');
  });

  it('retirada na loja: sem endereço nem taxa, e o restaurante marca como retirado', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja('27955550003', 'Pastel do Zé', '11.222.333/0001-81');
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({
        aberto: true,
        taxaEntregaCentavos: 700,
        tempoEntregaMin: 30,
        tempoEntregaMax: 45,
        tempoRetiradaMin: 10,
        tempoRetiradaMax: 20,
      })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ tempoEntregaMin: 50 }).expect(400); // mínimo > máximo
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Pastel', precoCentavos: 1000 })
      .expect(201);

    const pagina = await http().get('/lojas/link/pastel-do-ze').expect(200);
    expect(pagina.body.restaurante).toMatchObject({
      taxaEntregaCentavos: 700,
      tempoEntrega: { min: 30, max: 45 },
      tempoRetirada: { min: 10, max: 20 },
    });

    const cliente = await entrar('27966660001', 'Cliente');
    const pedir = (corpo: object) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({ restauranteId: id, formaPagamento: 'pix', itens: [{ itemId: item.body.id, quantidade: 2 }], ...corpo });

    await pedir({}).expect(400); // entrega sem endereço
    await pedir({ tipo: 'drone' }).expect(400);
    const p = await pedir({ tipo: 'retirada' }).expect(201);
    expect(p.body).toMatchObject({
      modo: 'retirada',
      taxaEntregaCentavos: 0,
      totalCentavos: 2000,
      enderecoEntrega: null,
    });
    await http().post(`/pagamentos/simulado/${p.body.pagamento.id}/confirmar`).expect(200);
    for (const status of ['em_preparo', 'pronto']) {
      await http()
        .post(`/restaurantes/meu/pedidos/${p.body.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);
    }
    await http()
      .post(`/restaurantes/meu/pedidos/${p.body.id}/status`)
      .set('Authorization', dono)
      .send({ status: 'em_rota' })
      .expect(403);
    const fim = await http()
      .post(`/restaurantes/meu/pedidos/${p.body.id}/status`)
      .set('Authorization', dono)
      .send({ status: 'entregue' })
      .expect(200);
    expect(fim.body.status).toBe('entregue');

    // Entrega continua cobrando a taxa.
    const e = await pedir({ tipo: 'entrega', endereco: 'Rua B, 2' }).expect(201);
    expect(e.body).toMatchObject({ modo: 'delivery', taxaEntregaCentavos: 700, totalCentavos: 2700 });

    // Sem retirada, o pedido de retirada é recusado.
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aceitaRetirada: false }).expect(200);
    await pedir({ tipo: 'retirada' }).expect(409);
  });
});
