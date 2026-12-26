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

describe('pagamento na entrega: dinheiro e débito', () => {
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

  async function preparar() {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja('27955550031', 'Guloso Burguer', '11.222.333/0001-81');
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ aberto: true, taxaEntregaCentavos: 500 })
      .expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X-Burguer', precoCentavos: 2500 })
      .expect(201);
    const cliente = await entrar('27966660031', 'Cliente');
    const pedir = (corpo: object) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({
          restauranteId: id,
          endereco: 'Rua Sete, 10',
          itens: [{ itemId: item.body.id, quantidade: 1 }],
          ...corpo,
        });
    return { dono, cliente, pedir };
  }

  /** Cadastra o entregador, leva o pedido até "saiu para entrega" e devolve o código do cliente. */
  async function despachar(dono: string, cliente: string, pedidoId: string) {
    const moto = await entrar('27988880031', 'Zé');
    await http()
      .post('/restaurantes/meu/entregadores')
      .set('Authorization', dono)
      .send({ nome: 'Zé', telefone: '27988880031', marcaMoto: 'Honda', modeloMoto: 'CG 160' })
      .expect(201);
    const entregadorId = (await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body[0].id;
    for (const status of ['em_preparo', 'pronto']) {
      await http().post(`/restaurantes/meu/pedidos/${pedidoId}/status`).set('Authorization', dono).send({ status }).expect(200);
    }
    await http().post(`/restaurantes/meu/pedidos/${pedidoId}/entregador`).set('Authorization', dono).send({ entregadorId }).expect(200);
    await http().post(`/entregador/entregas/${pedidoId}/saiu`).set('Authorization', moto).expect(200);
    const codigo = (await http().get(`/pedidos/${pedidoId}`).set('Authorization', cliente)).body.codigoEntrega as string;
    return { moto, codigo };
  }

  it('dinheiro: o pedido chega na hora ao restaurante, com o troco e a cidade no endereço', async () => {
    const { dono, pedir } = await preparar();
    await pedir({ formaPagamento: 'dinheiro', trocoParaCentavos: 2000 }).expect(400); // troco menor que o total
    await pedir({ formaPagamento: 'cheque' }).expect(400);
    const p = await pedir({ formaPagamento: 'dinheiro', trocoParaCentavos: 5000 }).expect(201);
    expect(p.body).toMatchObject({
      status: 'aceito',
      formaPagamento: 'dinheiro',
      trocoParaCentavos: 5000,
      totalCentavos: 3000,
      pagamento: null,
      enderecoEntrega: 'Rua Sete, 10, Vila Velha - ES',
    });
    const lista = await http().get('/restaurantes/meu/pedidos').set('Authorization', dono).expect(200);
    const doRestaurante = (lista.body.pedidos ?? lista.body).find((x: { id: string }) => x.id === p.body.id);
    // Vai direto para a cozinha, sem o restaurante aceitar.
    expect(doRestaurante.status).toBe('aceito');
  });

  it('débito: sem cobrança pelo app e sem troco', async () => {
    const { cliente, pedir } = await preparar();
    const p = await pedir({ formaPagamento: 'debito', trocoParaCentavos: 5000 }).expect(201);
    expect(p.body).toMatchObject({
      status: 'aceito',
      formaPagamento: 'debito',
      trocoParaCentavos: null,
      pagamento: null,
    });
    await http().get(`/pedidos/${p.body.id}/pagamento`).set('Authorization', cliente).expect(404);
    const pix = await pedir({ formaPagamento: 'pix' }).expect(201);
    expect(pix.body.status).toBe('aguardando_pagamento');
  });

  it('Pix e crédito também podem ser pagos na entrega, sem cobrança pelo app', async () => {
    const { pedir } = await preparar();
    for (const forma of ['pix_entrega', 'credito_entrega']) {
      const p = await pedir({ formaPagamento: forma, trocoParaCentavos: 5000 }).expect(201);
      expect(p.body).toMatchObject({ status: 'aceito', formaPagamento: forma, trocoParaCentavos: null, pagamento: null });
    }
  });

  it('o entregador troca a forma de pagamento na entrega, e o caixa recebe a nova forma', async () => {
    const { dono, cliente, pedir } = await preparar();
    const p = await pedir({ formaPagamento: 'dinheiro', trocoParaCentavos: 5000 }).expect(201);
    const { moto, codigo } = await despachar(dono, cliente, p.body.id);
    const entregar = (corpo: object) =>
      http().post(`/entregador/entregas/${p.body.id}/entregue`).set('Authorization', moto).send({ codigoEntrega: codigo, ...corpo });
    await entregar({ formaPagamento: 'pix' }).expect(400); // Pix pelo app não vale na porta
    await entregar({ formaPagamento: 'cheque' }).expect(400);
    await entregar({ formaPagamento: 'pix_entrega' }).expect(200);
    const fim = await http().get(`/pedidos/${p.body.id}`).set('Authorization', cliente).expect(200);
    expect(fim.body).toMatchObject({ status: 'entregue', formaPagamento: 'pix_entrega', trocoParaCentavos: null });
    const caixa = await http().get('/restaurantes/meu/comandas').set('Authorization', dono).expect(200);
    const comanda = caixa.body.comandas.find((c: { pedido: { id: string } }) => c.pedido.id === p.body.id);
    expect(comanda).toMatchObject({ formaSugerida: 'pix', pedido: { formaPagamento: 'pix_entrega' } });
  });

  it('sem troca, vale a forma que o cliente escolheu; pedido pago pelo app não muda', async () => {
    const { dono, cliente, pedir } = await preparar();
    const p = await pedir({ formaPagamento: 'debito' }).expect(201);
    const { moto, codigo } = await despachar(dono, cliente, p.body.id);
    await http()
      .post(`/entregador/entregas/${p.body.id}/entregue`)
      .set('Authorization', moto)
      .send({ codigoEntrega: codigo, formaPagamento: 'debito' })
      .expect(200);
    const fim = await http().get(`/pedidos/${p.body.id}`).set('Authorization', cliente).expect(200);
    expect(fim.body).toMatchObject({ status: 'entregue', formaPagamento: 'debito' });

    const app = await pedir({ formaPagamento: 'pix' }).expect(201);
    await http().post(`/pagamentos/simulado/${app.body.pagamento.id}/confirmar`).expect(200);
    for (const status of ['em_preparo', 'pronto']) {
      await http().post(`/restaurantes/meu/pedidos/${app.body.id}/status`).set('Authorization', dono).send({ status }).expect(200);
    }
    const entregadorId = (await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body[0].id;
    await http().post(`/restaurantes/meu/pedidos/${app.body.id}/entregador`).set('Authorization', dono).send({ entregadorId }).expect(200);
    await http().post(`/entregador/entregas/${app.body.id}/saiu`).set('Authorization', moto).expect(200);
    const codigo2 = (await http().get(`/pedidos/${app.body.id}`).set('Authorization', cliente)).body.codigoEntrega;
    const naPorta = await http()
      .post(`/entregador/entregas/${app.body.id}/entregue`)
      .set('Authorization', moto)
      .send({ codigoEntrega: codigo2, formaPagamento: 'dinheiro' })
      .expect(400);
    expect(naPorta.body.message).toContain('já foi pago pelo app');
  });
});
