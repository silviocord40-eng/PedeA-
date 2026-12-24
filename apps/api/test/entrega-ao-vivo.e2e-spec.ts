import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { type MensagemPush, EnviadorPush } from '../src/notificacoes/enviador-push.js';
import { type Estorno, GatewayPagamento, GatewaySimulado } from '../src/pagamentos/gateway.js';

class PushEspiao extends EnviadorPush {
  enviados: { tokens: string[]; mensagem: MensagemPush }[] = [];
  async enviar(tokens: string[], mensagem: MensagemPush) {
    this.enviados.push({ tokens, mensagem });
  }
  para(token: string) {
    return this.enviados.filter((e) => e.tokens.includes(token)).map((e) => e.mensagem);
  }
}

class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

class GatewayEspiao extends GatewaySimulado {
  estornos: { gatewayId: string; valorCentavos: number }[] = [];
  async estornar({ gatewayId, valorCentavos }: Estorno) {
    this.estornos.push({ gatewayId, valorCentavos });
  }
}

describe('entrega ao vivo e notificações', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  let gateway: GatewayEspiao;
  let push: PushEspiao;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    gateway = new GatewayEspiao();
    push = new PushEspiao();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .overrideProvider(GatewayPagamento)
      .useValue(gateway)
      .overrideProvider(EnviadorPush)
      .useValue(push)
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

  /** Loja aprovada, aberta, com taxa de entrega de R$ 6 e cardápio com Moqueca (com adicionais) e Água. */
  async function montarLoja() {
    const dono = await entrar('27998887766', 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca da Praia', cnpj: '11.222.333/0001-81', telefone: '27998887766', endereco: 'Praia da Costa' })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http().post(`/admin/restaurantes/${loja.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ aberto: true, taxaEntregaCentavos: 600 })
      .expect(200);

    const moqueca = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', precoCentavos: 8990 })
      .expect(201);
    const grupo = await http()
      .post(`/restaurantes/meu/itens/${moqueca.body.id}/grupos`)
      .set('Authorization', dono)
      .send({ nome: 'Acompanhamento', minimo: 1, maximo: 1, opcoes: [{ nome: 'Arroz' }, { nome: 'Pirão', precoCentavos: 500 }] })
      .expect(201);
    const agua = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Água', precoCentavos: 400 })
      .expect(201);
    const pirao = grupo.body.adicionais.find((a: { nome: string }) => a.nome === 'Pirão').id as string;
    return { dono, lojaId: loja.body.id as string, moquecaId: moqueca.body.id as string, aguaId: agua.body.id as string, pirao };
  }

  const esperar = () => new Promise((r) => setTimeout(r, 100));

  it('notifica restaurante, entregador e cliente, e mostra a posição do entregador só em rota', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const joao = await entrar('27988881111', 'João');
    await http()
      .post('/restaurantes/meu/entregadores')
      .set('Authorization', loja.dono)
      .send({ nome: 'João', telefone: '27988881111', marcaMoto: 'Honda', modeloMoto: 'CG 160' })
      .expect(201);
    const entregadorId = (await http().get('/restaurantes/meu/entregadores').set('Authorization', loja.dono)).body[0].id;

    const tokens = { dono: 'ExponentPushToken[dono]', cliente: 'ExponentPushToken[cliente]', joao: 'ExponentPushToken[joao]' };
    await http().post('/dispositivos').set('Authorization', loja.dono).send({ token: tokens.dono, plataforma: 'android' }).expect(204);
    await http().post('/dispositivos').set('Authorization', cliente).send({ token: tokens.cliente, plataforma: 'ios' }).expect(204);
    await http().post('/dispositivos').set('Authorization', joao).send({ token: tokens.joao, plataforma: 'android' }).expect(204);
    await http().post('/dispositivos').set('Authorization', joao).send({ token: 'qualquer', plataforma: 'android' }).expect(400);

    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({ restauranteId: loja.lojaId, endereco: 'Rua Sete, 10', formaPagamento: 'pix', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    const pedidoId = criado.body.id as string;
    await esperar();
    expect(push.para(tokens.dono)).toHaveLength(0); // ainda não pagou

    await http().post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`).expect(200);
    await esperar();
    expect(push.para(tokens.dono).at(-1)).toMatchObject({
      titulo: expect.stringContaining('Delivery novo'),
      corpo: expect.stringContaining('Já pago pelo app'),
      dados: { tela: 'restaurante/pedidos', pedidoId },
    });

    for (const status of ['em_preparo', 'pronto']) {
      await http().post(`/restaurantes/meu/pedidos/${pedidoId}/status`).set('Authorization', loja.dono).send({ status }).expect(200);
    }
    // Antes de sair para entrega, ninguém vê a posição.
    await http().post('/entregador/localizacao').set('Authorization', joao).send({ latitude: -20.33, longitude: -40.29 }).expect(204);
    expect((await http().get(`/pedidos/${pedidoId}`).set('Authorization', cliente)).body.entregador).toBeNull();

    await http()
      .post(`/restaurantes/meu/pedidos/${pedidoId}/entregador`)
      .set('Authorization', loja.dono)
      .send({ entregadorId })
      .expect(200);
    await esperar();
    expect(push.para(tokens.joao).at(-1)).toMatchObject({
      titulo: expect.stringContaining('pronto para buscar'),
      corpo: expect.stringContaining('Rua Sete, 10, Vila Velha - ES'),
      dados: { tela: 'entregador', pedidoId },
    });
    // Só o entregador marca que saiu para entrega.
    await http().post(`/entregador/entregas/${pedidoId}/saiu`).set('Authorization', joao).expect(200);
    await esperar();
    expect(push.para(tokens.cliente).map((m) => m.corpo)).toEqual([
      // Pago pelo app vai direto para a cozinha: um aviso só, sem o "aceitou".
      expect.stringContaining('já foi para a cozinha'),
      expect.stringContaining('em preparo'),
      expect.stringContaining('pronto'),
      expect.stringContaining('saiu para entrega com João'),
    ]);

    await http().post('/entregador/localizacao').set('Authorization', joao).send({ latitude: -20.3297, longitude: -40.2925 }).expect(204);
    const emRota = await http().get(`/pedidos/${pedidoId}`).set('Authorization', cliente).expect(200);
    expect(emRota.body.entregador.localizacao).toMatchObject({ latitude: -20.3297, longitude: -40.2925 });

    await http().post('/entregador/localizacao').set('Authorization', joao).send({ latitude: 200, longitude: 0 }).expect(400);
    await http().post('/entregador/localizacao').set('Authorization', cliente).send({ latitude: -20, longitude: -40 }).expect(403);

    await http()
      .post(`/entregador/entregas/${pedidoId}/entregue`)
      .set('Authorization', joao)
      .send({ codigoEntrega: emRota.body.codigoEntrega })
      .expect(200);
    const fim = await http().get(`/pedidos/${pedidoId}`).set('Authorization', cliente).expect(200);
    expect(fim.body.entregador.localizacao).toBeNull();
    await esperar();
    expect(push.para(tokens.cliente).at(-1)?.corpo).toContain('entregue');

    // Pedido pela mesa avisa o restaurante na hora.
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', loja.dono).send({ numero: '2' }).expect(201);
    const antes = push.para(tokens.dono).length;
    await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    await esperar();
    expect(push.para(tokens.dono)).toHaveLength(antes + 1);
    expect(push.para(tokens.dono).at(-1)?.titulo).toBe('Pedido novo na mesa 2');

    // Ao sair do app, o celular para de receber.
    await http().delete(`/dispositivos/${encodeURIComponent(tokens.cliente)}`).set('Authorization', cliente).expect(204);
  });

  it('avisa toda a equipe que cuida dos pedidos, e o caixa quando a mesa pede a conta', async () => {
    const loja = await montarLoja();
    const equipe = [
      { nome: 'Ana', cargo: 'garcom', telefone: '27911110061' },
      { nome: 'Bia', cargo: 'caixa', telefone: '27911110062' },
      { nome: 'Caio', cargo: 'cozinheiro', telefone: '27911110063' },
      { nome: 'Duda', cargo: 'cozinheiro', telefone: '27911110064' },
    ];
    const tokens: Record<string, string> = { dono: 'ExponentPushToken[dono]' };
    await http().post('/dispositivos').set('Authorization', loja.dono).send({ token: tokens.dono, plataforma: 'android' }).expect(204);
    for (const p of equipe) {
      const criado = await http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', loja.dono)
        .send({ ...p, senha: 'segredo1' })
        .expect(201);
      if (p.nome === 'Duda')
        await http().patch(`/restaurantes/meu/funcionarios/${criado.body.id}`).set('Authorization', loja.dono).send({ habilitado: false }).expect(200);
      const login = await http().post('/auth/login').send({ telefone: p.telefone, senha: 'segredo1' }).expect(200);
      tokens[p.nome] = `ExponentPushToken[${p.nome}]`;
      await http()
        .post('/dispositivos')
        .set('Authorization', `Bearer ${login.body.token}`)
        .send({ token: tokens[p.nome], plataforma: 'android' })
        .expect(204);
    }

    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', loja.dono).send({ numero: '7' }).expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ nomeCliente: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 2 }] })
      .expect(201);
    await esperar();
    for (const quem of ['dono', 'Ana', 'Bia', 'Caio'])
      expect(push.para(tokens[quem]).at(-1)).toMatchObject({ titulo: 'Pedido novo na mesa 7', corpo: expect.stringContaining('R$ 8,00') });
    expect(push.para(tokens.Duda)).toHaveLength(0); // desabilitada não recebe

    // Pedido com pagamento na entrega chega na hora, para a equipe toda.
    const cliente = await entrar('27911112233', 'Cliente');
    const tokenCliente = 'ExponentPushToken[cliente2]';
    await http().post('/dispositivos').set('Authorization', cliente).send({ token: tokenCliente, plataforma: 'ios' }).expect(204);
    const delivery = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({ restauranteId: loja.lojaId, endereco: 'Rua Sete, 10', formaPagamento: 'dinheiro', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    await esperar();
    expect(push.para(tokens.Caio).at(-1)).toMatchObject({
      titulo: expect.stringContaining('Delivery novo'),
      corpo: expect.stringContaining('Pagamento em dinheiro'),
    });

    // O restaurante cancela: o cliente fica sabendo.
    await http()
      .post(`/restaurantes/meu/pedidos/${delivery.body.id}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);
    await esperar();
    expect(push.para(tokenCliente).at(-1)?.corpo).toContain('O restaurante cancelou o pedido');

    // A mesa pede a conta: avisa o dono e quem cuida do caixa. Sem mesas distribuídas, todos os garçons também.
    const antes = Object.fromEntries(Object.entries(tokens).map(([k, t]) => [k, push.para(t).length]));
    await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'pix' }).expect(200);
    await esperar();
    expect(push.para(tokens.dono).at(-1)?.titulo).toBe('Mesa 7 pediu para fechar a comanda');
    expect(push.para(tokens.Bia).at(-1)?.titulo).toBe('Mesa 7 pediu para fechar a comanda');
    expect(push.para(tokens.Ana)).toHaveLength(antes.Ana + 1);
    expect(push.para(tokens.Ana).at(-1)?.titulo).toBe('Mesa 7 pediu a conta');
    expect(push.para(tokens.Caio)).toHaveLength(antes.Caio);
  });
});
