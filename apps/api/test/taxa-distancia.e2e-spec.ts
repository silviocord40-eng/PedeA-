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

describe('taxa de entrega por distância', () => {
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
      .send({
        telefone: celular,
        codigo: sms.ultimo.get(`+55${celular}`),
        nome,
      })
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

  async function lojaAberta(corpo: object) {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja(
      '27955550003',
      'Pastel do Zé',
      '11.222.333/0001-81',
    );
    await http()
      .post(`/admin/restaurantes/${id}/aprovar`)
      .set('Authorization', admin)
      .expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ aberto: true, ...corpo })
      .expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Pastel', precoCentavos: 1000 })
      .expect(201);
    const cliente = await entrar('27966660001', 'Cliente');
    const pedir = (corpo: object) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({
          restauranteId: id,
          formaPagamento: 'dinheiro',
          itens: [{ itemId: item.body.id, quantidade: 1 }],
          ...corpo,
        });
    return { dono, id, pedir, cliente, itemId: item.body.id as string };
  }

  const LOJA = { latitude: -20.33, longitude: -40.29 };
  // 0,03 grau de latitude ≈ 3,3 km; 0,1 grau ≈ 11 km.
  const PERTO = { latitude: -20.3, longitude: -40.29 };
  const LONGE = { latitude: -20.23, longitude: -40.29 };

  it('só cobra por distância com a loja marcada no mapa', async () => {
    const { dono } = await lojaAberta({});
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ taxaPorKmCentavos: 150 })
      .expect(400);
    const r = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({
        local: LOJA,
        taxaEntregaCentavos: 500,
        taxaPorKmCentavos: 150,
        distanciaInclusaMetros: 2000,
        raioEntregaMetros: 8000,
      })
      .expect(200);
    expect(r.body).toMatchObject({
      ...LOJA,
      taxaPorKmCentavos: 150,
      distanciaInclusaMetros: 2000,
    });
    // Não dá para tirar a loja do mapa enquanto cobra por distância.
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ local: null })
      .expect(400);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ local: null, taxaPorKmCentavos: null })
      .expect(200);
  });

  it('o cliente vê e paga a taxa pela distância até o endereço', async () => {
    const { id, pedir } = await lojaAberta({
      local: LOJA,
      taxaEntregaCentavos: 500,
      taxaPorKmCentavos: 150,
      distanciaInclusaMetros: 2000,
      raioEntregaMetros: 8000,
    });
    const cardapio = await http().get(`/lojas/${id}/cardapio`).expect(200);
    expect(cardapio.body.restaurante).toMatchObject({
      taxaEntregaCentavos: 500,
      taxaPorDistancia: { porKmCentavos: 150, inclusaMetros: 2000 },
      raioEntregaMetros: 8000,
    });
    expect(cardapio.body.restaurante.latitude).toBeUndefined();

    const cotacao = await http()
      .get(`/lojas/${id}/taxa-entrega`)
      .query(PERTO)
      .expect(200);
    expect(cotacao.body.taxaEntregaCentavos).toBe(800); // R$ 5 + 2 km a mais × R$ 1,50
    expect(cotacao.body.distanciaMetros).toBeGreaterThan(3300);
    await http().get(`/lojas/${id}/taxa-entrega`).query(LONGE).expect(409);
    await http().get(`/lojas/${id}/taxa-entrega`).expect(400);

    const p = await pedir({ endereco: 'Rua B, 20', ...PERTO }).expect(201);
    expect(p.body).toMatchObject({
      taxaEntregaCentavos: 800,
      totalCentavos: 1800,
    });
    expect(p.body.distanciaEntregaMetros).toBe(cotacao.body.distanciaMetros);

    const fora = await pedir({ endereco: 'Rua C, 30', ...LONGE }).expect(409);
    expect(fora.body.message).toMatch(/entrega até 8 km/);
    // Sem ponto no mapa (e sem Google para achar o endereço), não dá para medir.
    await pedir({ endereco: 'Rua D, 40' }).expect(400);
    // Retirada continua sem taxa.
    const r = await pedir({ tipo: 'retirada', formaPagamento: 'debito' }).expect(201);
    expect(r.body.taxaEntregaCentavos).toBe(0);
  });

  it('taxa fixa continua igual, mas respeita o raio quando há ponto', async () => {
    const { pedir } = await lojaAberta({
      local: LOJA,
      taxaEntregaCentavos: 700,
      raioEntregaMetros: 5000,
    });
    const p = await pedir({ endereco: 'Rua B, 20', ...PERTO }).expect(201);
    expect(p.body).toMatchObject({
      taxaEntregaCentavos: 700,
      distanciaEntregaMetros: null,
    });
    await pedir({ endereco: 'Rua C, 30', ...LONGE }).expect(409);
    const semPonto = await pedir({ endereco: 'Rua D, 40' }).expect(201);
    expect(semPonto.body.taxaEntregaCentavos).toBe(700);
  });
  it('entrega grátis a partir do valor mínimo do pedido', async () => {
    const { id, pedir, itemId } = await lojaAberta({
      local: LOJA,
      taxaEntregaCentavos: 500,
      taxaPorKmCentavos: 150,
      distanciaInclusaMetros: 2000,
      entregaGratisAcimaCentavos: 2000,
    });
    const cardapio = await http().get(`/lojas/${id}/cardapio`).expect(200);
    expect(cardapio.body.restaurante.entregaGratisAcimaCentavos).toBe(2000);
    // 1 pastel (R$ 10,00): paga a entrega; 2 pastéis (R$ 20,00): entrega grátis.
    const paga = await pedir({ endereco: 'Rua B, 20', ...PERTO }).expect(201);
    expect(paga.body).toMatchObject({
      taxaEntregaCentavos: 800,
      totalCentavos: 1800,
    });
    const gratis = await pedir({
      endereco: 'Rua B, 20',
      ...PERTO,
      itens: [{ itemId, quantidade: 2 }],
    }).expect(201);
    expect(gratis.body).toMatchObject({
      taxaEntregaCentavos: 0,
      totalCentavos: 2000,
    });
  });
  it('avisa antes do pagamento quando o endereço fica fora da área', async () => {
    const { id, cliente, pedir } = await lojaAberta({
      local: LOJA,
      taxaEntregaCentavos: 700,
      raioEntregaMetros: 5000,
    });
    const cotar = (corpo: object) =>
      http()
        .post('/pedidos/cotar-entrega')
        .set('Authorization', cliente)
        .send({ restauranteId: id, ...corpo });
    // Precisa estar logado.
    await http()
      .post('/pedidos/cotar-entrega')
      .send({ restauranteId: id, ...PERTO })
      .expect(401);
    const dentro = await cotar({ endereco: 'Rua B, 20', ...PERTO }).expect(200);
    expect(dentro.body).toEqual({
      taxaEntregaCentavos: 700,
      distanciaMetros: null,
    });
    const fora = await cotar({ endereco: 'Rua C, 30', ...LONGE }).expect(409);
    expect(fora.body.message).toMatch(/entrega até 5 km/);
    // Sem endereço nenhum, nada a cotar.
    await cotar({}).expect(400);

    // Endereço salvo no cadastro (o app só o vê mascarado): a cotação usa o ponto salvo.
    await http()
      .patch('/auth/eu')
      .set('Authorization', cliente)
      .send({ endereco: 'Rua C, 30', ...LONGE })
      .expect(200);
    const salvoFora = await cotar({ usarEnderecoSalvo: true }).expect(409);
    expect(salvoFora.body.message).toBe(fora.body.message);
    // E o pedido, se chegar a ser enviado, continua recusado pelo mesmo motivo.
    await pedir({ usarEnderecoSalvo: true }).expect(409);
  });
});
