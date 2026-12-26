import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { HttpFocusNfe } from '../src/fiscal/focus-nfe.js';
import { HttpMercadoPago } from '../src/pagamentos/mercado-pago.js';

/** Guarda o código em vez de mandar o SMS. */
export class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

/** API com o banco em memória, e atalhos para o que quase todo teste faz: entrar e montar uma loja aprovada. */
export async function subirApi(mercadoPago?: HttpMercadoPago, focus?: HttpFocusNfe) {
  const sms = new SmsDeTeste();
  const montagem = Test.createTestingModule({ imports: [AppModule] }).overrideProvider(EnviadorSms).useValue(sms);
  if (mercadoPago) montagem.overrideProvider(HttpMercadoPago).useValue(mercadoPago);
  if (focus) montagem.overrideProvider(HttpFocusNfe).useValue(focus);
  const modulo = await montagem.compile();
  const app: INestApplication<App> = modulo.createNestApplication();
  await app.init();
  const http = () => request(app.getHttpServer());

  async function entrar(celular: string, nome: string): Promise<string> {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    const res = await http()
      .post('/auth/entrar')
      .send({ telefone: celular, codigo: sms.ultimo.get(`+55${celular}`), nome })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function comSenha(telefone: string, senha: string): Promise<string> {
    const res = await http().post('/auth/login').send({ telefone, senha }).expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function montarLoja() {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550061', 'Dono da Loja');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso Burguer', cnpj: '11.222.333/0001-81', telefone: '27955550061', endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    // Pelo app, com o Mercado Pago, só depois de conectar a conta.
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send(mercadoPago ? { naEntrega: true } : { online: true, naEntrega: true })
      .expect(200);
    const criarItem = async (dados: object): Promise<string> =>
      (await http().post('/restaurantes/meu/itens').set('Authorization', dono).send(dados).expect(201)).body.id;
    const contratar = async (nome: string, cargo: string, telefone: string, extra: object = {}) => {
      const f = await http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', dono)
        .send({ nome, cargo, telefone, senha: 'segredo1', ...extra })
        .expect(201);
      return { id: f.body.id as string, token: await comSenha(telefone, 'segredo1') };
    };
    const pedir = (cliente: string, itens: { itemId: string; quantidade: number }[], extra: object = {}) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({ restauranteId: r.body.id, endereco: 'Rua Sete, 10', formaPagamento: 'dinheiro', itens, ...extra });
    const status = (quem: string, pedidoId: string, corpo: object) =>
      http().post(`/restaurantes/meu/pedidos/${pedidoId}/status`).set('Authorization', quem).send(corpo);
    const excluir = (quem: string, pedidoId: string, corpo: object = {}) =>
      http().delete(`/restaurantes/meu/pedidos/${pedidoId}`).set('Authorization', quem).send(corpo);
    return { admin, dono, lojaId: r.body.id as string, criarItem, contratar, pedir, status, excluir };
  }

  return { app, sms, http, entrar, comSenha, montarLoja };
}

export type Api = Awaited<ReturnType<typeof subirApi>>;
