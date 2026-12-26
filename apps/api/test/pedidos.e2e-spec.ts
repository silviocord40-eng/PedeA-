import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import {
  type Estorno,
  GatewayPagamento,
  GatewaySimulado,
} from '../src/pagamentos/gateway.js';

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

describe('pedidos', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  let gateway: GatewayEspiao;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    gateway = new GatewayEspiao();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .overrideProvider(GatewayPagamento)
      .useValue(gateway)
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

  /** Loja aprovada, aberta, com taxa de entrega de R$ 6 e cardápio com Moqueca (com adicionais) e Água. */
  async function montarLoja() {
    const dono = await entrar('27998887766', 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Moqueca da Praia',
        cnpj: '11.222.333/0001-81',
        telefone: '27998887766',
        endereco: 'Praia da Costa',
      })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http()
      .post(`/admin/restaurantes/${loja.body.id}/aprovar`)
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
      .send({
        nome: 'Acompanhamento',
        minimo: 1,
        maximo: 1,
        opcoes: [{ nome: 'Arroz' }, { nome: 'Pirão', precoCentavos: 500 }],
      })
      .expect(201);
    const agua = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Água', precoCentavos: 400 })
      .expect(201);
    const pirao = grupo.body.adicionais.find(
      (a: { nome: string }) => a.nome === 'Pirão',
    ).id as string;
    return {
      dono,
      lojaId: loja.body.id as string,
      moquecaId: moqueca.body.id as string,
      aguaId: agua.body.id as string,
      pirao,
    };
  }

  it('delivery: paga, o restaurante aceita e prepara, e o cliente vê o código de entrega', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');

    // Sem lista pública: o cliente abre o link do restaurante.
    await http().get('/lojas').expect(404);
    const pagina = await http().get('/lojas/link/moqueca-da-praia').expect(200);
    expect(pagina.body.restaurante).toMatchObject({
      nome: 'Moqueca da Praia',
      aberto: true,
      slug: 'moqueca-da-praia',
      aceitaRetirada: true,
      tempoEntrega: { min: 40, max: 60 },
    });

    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua Sete, 10, Centro, Vila Velha',
        formaPagamento: 'pix',
        // O app manda um preço errado de propósito: o servidor ignora e calcula pelo cardápio.
        itens: [
          {
            itemId: loja.moquecaId,
            quantidade: 1,
            adicionais: [loja.pirao],
            precoCentavos: 1,
          },
          { itemId: loja.aguaId, quantidade: 2 },
        ],
      })
      .expect(201);
    expect(criado.body).toMatchObject({
      status: 'aguardando_pagamento',
      subtotalCentavos: 8990 + 500 + 800,
      totalCentavos: 8990 + 500 + 800 + 600,
    });
    expect(criado.body.pagamento.pixCopiaECola).toContain('PEDEAI-SIMULADO');
    expect(criado.body.codigoEntrega).toBeUndefined();

    // Antes de pagar, o restaurante não vê o pedido.
    const antes = await http()
      .get('/restaurantes/meu/pedidos')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(antes.body).toHaveLength(0);

    await http()
      .post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`)
      .expect(200);
    const painel = await http()
      .get('/restaurantes/meu/pedidos')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(painel.body).toHaveLength(1);
    // Pago pelo app vai direto para a cozinha, sem o restaurante aceitar.
    expect(painel.body[0]).toMatchObject({
      status: 'aceito',
      enderecoEntrega: 'Rua Sete, 10, Centro, Vila Velha',
    });
    expect(painel.body[0].itens[0]).toMatchObject({
      nome: 'Moqueca',
      adicionais: 'Pirão',
      precoUnitarioCentavos: 9490,
    });
    expect(painel.body[0].codigoEntrega).toBeUndefined();

    const pedidoId = criado.body.id as string;
    for (const status of ['em_preparo', 'pronto']) {
      await http()
        .post(`/restaurantes/meu/pedidos/${pedidoId}/status`)
        .set('Authorization', loja.dono)
        .send({ status })
        .expect(200);
    }
    // Não dá para pular de "pronto" para "entregue".
    await http()
      .post(`/restaurantes/meu/pedidos/${pedidoId}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'entregue' })
      .expect(409);

    const visto = await http()
      .get(`/pedidos/${pedidoId}`)
      .set('Authorization', cliente)
      .expect(200);
    expect(visto.body.status).toBe('pronto');
    // Antes de chegar, ainda não dá para avaliar.
    await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', cliente)
      .send({ nota: 10 })
      .expect(400);
    expect(visto.body.codigoEntrega).toMatch(/^\d{4}$/);
    expect(visto.body.entregador).toBeNull();
    // "Falar com o restaurante": o pedido traz o nome e o WhatsApp da loja (sem WhatsApp, o celular do cadastro).
    expect(visto.body.restaurante).toBe('Moqueca da Praia');
    expect(visto.body.whatsappRestaurante).toBe('+5527998887766');
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', loja.dono)
      .send({ whatsapp: '(27) 99111-2233' })
      .expect(200);
    const comWhats = await http()
      .get(`/pedidos/${pedidoId}`)
      .set('Authorization', cliente)
      .expect(200);
    expect(comWhats.body.whatsappRestaurante).toBe('+5527991112233');

    // O restaurante escolhe o entregador, mas só ele marca que saiu para entrega.
    const joao = await http()
      .post('/restaurantes/meu/entregadores')
      .set('Authorization', loja.dono)
      .send({
        nome: 'João',
        telefone: '(27) 98888-1111',
        marcaMoto: 'Honda',
        modeloMoto: 'CG 160',
      })
      .expect(201);
    await http()
      .post(`/restaurantes/meu/pedidos/${pedidoId}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'em_rota', entregadorId: joao.body.id })
      .expect(403);
    await http()
      .post(`/restaurantes/meu/pedidos/${pedidoId}/entregador`)
      .set('Authorization', loja.dono)
      .send({ entregadorId: joao.body.id })
      .expect(200);
    const entregador = await entrar('27988881111', 'João');
    await http()
      .post(`/entregador/entregas/${pedidoId}/saiu`)
      .set('Authorization', entregador)
      .expect(200);

    const emRota = await http()
      .get(`/pedidos/${pedidoId}`)
      .set('Authorization', cliente)
      .expect(200);
    expect(emRota.body.status).toBe('em_rota');
    expect(emRota.body.entregador).toMatchObject({
      nome: 'João',
      marcaMoto: 'Honda',
      modeloMoto: 'CG 160',
    });

    // Entregue só com o código que o cliente vê no app.
    await http()
      .post(`/restaurantes/meu/pedidos/${pedidoId}/status`)
      .set('Authorization', loja.dono)
      .send({
        status: 'entregue',
        codigoEntrega: '0000' === visto.body.codigoEntrega ? '1111' : '0000',
      })
      .expect(400);

    // O entregador entra com o celular cadastrado e vê a entrega com endereço e produtos.
    const estranho = await entrar('27955554444', 'Não é entregador');
    await http()
      .get('/entregador/entregas')
      .set('Authorization', estranho)
      .expect(403);
    const entregas = await http()
      .get('/entregador/entregas')
      .set('Authorization', entregador)
      .expect(200);
    expect(entregas.body).toHaveLength(1);
    expect(entregas.body[0]).toMatchObject({
      id: pedidoId,
      status: 'em_rota',
      restaurante: 'Moqueca da Praia',
      enderecoEntrega: 'Rua Sete, 10, Centro, Vila Velha',
    });
    expect(entregas.body[0].itens).toHaveLength(2);
    expect(entregas.body[0].codigoEntrega).toBeUndefined();
    await http()
      .post(`/entregador/entregas/${pedidoId}/entregue`)
      .set('Authorization', estranho)
      .send({ codigoEntrega: visto.body.codigoEntrega })
      .expect(404);
    await http()
      .post(`/entregador/entregas/${pedidoId}/entregue`)
      .set('Authorization', entregador)
      .send({ codigoEntrega: visto.body.codigoEntrega })
      .expect(200);

    const fim = await http()
      .get(`/pedidos/${pedidoId}`)
      .set('Authorization', cliente)
      .expect(200);
    expect(fim.body.historico.map((h: { para: string }) => h.para)).toEqual([
      'aguardando_pagamento',
      'pago',
      'aceito',
      'em_preparo',
      'pronto',
      'em_rota',
      'entregue',
    ]);
    expect(fim.body.avaliacaoNota).toBeNull();

    // Depois que chega, o cliente avalia de 0 a 10, com uma observação, uma vez só.
    await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', cliente)
      .send({ nota: 11 })
      .expect(400);
    await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', cliente)
      .send({ nota: -1 })
      .expect(400);
    await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', estranho)
      .send({ nota: 0 })
      .expect(404);
    const avaliado = await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', cliente)
      .send({ nota: 9, observacao: '  Chegou quentinho  ' })
      .expect(200);
    expect(avaliado.body).toMatchObject({
      avaliacaoNota: 9,
      avaliacaoObservacao: 'Chegou quentinho',
    });
    expect(avaliado.body.avaliadoEm).toBeTruthy();
    await http()
      .post(`/pedidos/${pedidoId}/avaliacao`)
      .set('Authorization', cliente)
      .send({ nota: 3 })
      .expect(400);
    // A loja vê a avaliação no painel.
    const todos = await http()
      .get('/restaurantes/meu/pedidos?todos=sim')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(todos.body[0]).toMatchObject({
      avaliacaoNota: 9,
      avaliacaoObservacao: 'Chegou quentinho',
    });
  });

  it('entregadores: cadastro com moto, edição, telefone repetido e remoção', async () => {
    const loja = await montarLoja();
    const url = '/restaurantes/meu/entregadores';
    await http()
      .post(url)
      .set('Authorization', loja.dono)
      .send({ nome: 'Ana', telefone: '27988882222' })
      .expect(400);
    await http()
      .post(url)
      .set('Authorization', loja.dono)
      .send({
        nome: 'Ana',
        telefone: '123',
        marcaMoto: 'Yamaha',
        modeloMoto: 'Factor 150',
      })
      .expect(400);
    const ana = await http()
      .post(url)
      .set('Authorization', loja.dono)
      .send({
        nome: 'Ana',
        telefone: '27988882222',
        marcaMoto: 'Yamaha',
        modeloMoto: 'Factor 150',
      })
      .expect(201);
    expect(ana.body).toMatchObject({
      nome: 'Ana',
      telefone: '+5527988882222',
      marcaMoto: 'Yamaha',
      modeloMoto: 'Factor 150',
    });
    await http()
      .post(url)
      .set('Authorization', loja.dono)
      .send({
        nome: 'Outra',
        telefone: '27988882222',
        marcaMoto: 'Honda',
        modeloMoto: 'Biz',
      })
      .expect(409);

    await http()
      .patch(`${url}/${ana.body.id}`)
      .set('Authorization', loja.dono)
      .send({ modeloMoto: 'Fazer 250' })
      .expect(200);
    const lista = await http()
      .get(url)
      .set('Authorization', loja.dono)
      .expect(200);
    expect(lista.body).toEqual([
      expect.objectContaining({ nome: 'Ana', modeloMoto: 'Fazer 250' }),
    ]);

    // Outro dono não mexe nos entregadores desta loja.
    const outro = await entrar('27977776666', 'Outro dono');
    await http()
      .post('/restaurantes')
      .set('Authorization', outro)
      .send({
        nome: 'Pastel do Outro',
        cnpj: '11.444.777/0001-61',
        telefone: '27977776666',
        endereco: 'Itapuã',
      })
      .expect(201);
    await http()
      .delete(`${url}/${ana.body.id}`)
      .set('Authorization', outro)
      .expect(404);

    await http()
      .delete(`${url}/${ana.body.id}`)
      .set('Authorization', loja.dono)
      .expect(204);
    expect(
      (await http().get(url).set('Authorization', loja.dono).expect(200)).body,
    ).toEqual([]);
  });

  it('delivery cancelado pelo restaurante depois de pago (já na cozinha) gera estorno automático', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua A',
        formaPagamento: 'cartao',
        itens: [{ itemId: loja.aguaId }],
      })
      .expect(201);
    await http()
      .post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`)
      .expect(200);
    await http()
      .post(`/restaurantes/meu/pedidos/${criado.body.id}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'em_preparo' })
      .expect(200);
    await http()
      .post(`/restaurantes/meu/pedidos/${criado.body.id}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);
    expect(gateway.estornos).toEqual([
      { gatewayId: expect.stringMatching(/^sim_/), valorCentavos: 400 + 600 },
    ]);
    const pagamento = await http()
      .get(`/pedidos/${criado.body.id}/pagamento`)
      .set('Authorization', cliente)
      .expect(200);
    expect(pagamento.body.status).toBe('estornada');
  });

  it('cliente cancela antes de pagar, sem estorno; não pode cancelar depois de pago', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const corpo = {
      restauranteId: loja.lojaId,
      endereco: 'Rua A',
      formaPagamento: 'pix',
      itens: [{ itemId: loja.aguaId }],
    };

    const a = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(corpo)
      .expect(201);
    await http()
      .post(`/pedidos/${a.body.id}/cancelar`)
      .set('Authorization', cliente)
      .expect(200);
    expect(gateway.estornos).toHaveLength(0);

    const b = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(corpo)
      .expect(201);
    await http()
      .post(`/pagamentos/simulado/${b.body.pagamento.id}/confirmar`)
      .expect(200);
    await http()
      .post(`/pedidos/${b.body.id}/cancelar`)
      .set('Authorization', cliente)
      .expect(409);
  });

  it('valida loja fechada, adicional obrigatório e pedido de outro cliente', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const outro = await entrar('27933334444', 'Outro');

    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua A',
        formaPagamento: 'pix',
        itens: [{ itemId: loja.moquecaId }],
      })
      .expect(400);

    const ok = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua A',
        formaPagamento: 'pix',
        itens: [{ itemId: loja.aguaId }],
      })
      .expect(201);
    await http()
      .get(`/pedidos/${ok.body.id}`)
      .set('Authorization', outro)
      .expect(404);

    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', loja.dono)
      .send({ aberto: false })
      .expect(200);
    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua A',
        formaPagamento: 'pix',
        itens: [{ itemId: loja.aguaId }],
      })
      .expect(409);
  });

  it('mesa: QR Code, pedido sem login, cozinha, conta e fechamento', async () => {
    const loja = await montarLoja();
    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '5' })
      .expect(201);
    expect(mesa.body.link).toMatch(/\/mesa\/[\w-]+$/);
    expect(mesa.body.qrCodePng).toMatch(/^data:image\/png;base64,/);
    const codigo = mesa.body.link.split('/').at(-1);
    await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '5' })
      .expect(409);

    const pagina = await http().get(`/mesas/${codigo}`).expect(200);
    expect(pagina.body).toMatchObject({
      restaurante: { nome: 'Moqueca da Praia' },
      mesa: { numero: '5' },
      conta: null,
    });

    const p1 = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({
        nome: 'Ana',
        itens: [{ itemId: loja.moquecaId, adicionais: [loja.pirao] }],
      })
      .expect(201);
    expect(p1.body).toMatchObject({
      modo: 'mesa',
      status: 'aceito',
      totalCentavos: 9490,
      nomeCliente: 'Ana',
    });
    await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: loja.aguaId, quantidade: 2 }] })
      .expect(201);

    // Mesa recebe o pedido na hora, sem esperar pagamento.
    const painel = await http()
      .get('/restaurantes/meu/pedidos')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(painel.body).toHaveLength(2);

    const conta = await http().get(`/mesas/${codigo}`).expect(200);
    expect(conta.body.conta.totalCentavos).toBe(9490 + 800);

    await http()
      .post(`/restaurantes/meu/mesas/${mesa.body.id}/fechar-conta`)
      .set('Authorization', loja.dono)
      .expect(409);

    for (const p of painel.body) {
      for (const status of ['em_preparo', 'pronto', 'servido']) {
        await http()
          .post(`/restaurantes/meu/pedidos/${p.id}/status`)
          .set('Authorization', loja.dono)
          .send({ status })
          .expect(200);
      }
    }
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.body.id}/fechar-conta`)
      .set('Authorization', loja.dono)
      .expect(200);
    const depois = await http().get(`/mesas/${codigo}`).expect(200);
    expect(depois.body.conta).toBeNull();
    expect(gateway.estornos).toHaveLength(0);

    await http().get('/mesas/codigo-que-nao-existe').expect(404);
  });
});
