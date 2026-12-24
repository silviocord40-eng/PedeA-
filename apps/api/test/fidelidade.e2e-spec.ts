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

describe('programa de fidelidade', () => {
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

  it('o dono escolhe o produto e a quantidade; a cada N compradas, 1 sai de graça', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550071', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Açaí da Praia',
        cnpj: '11.222.333/0001-81',
        telefone: '27955550071',
        endereco: 'Rua A, 1',
      })
      .expect(201);
    const id = r.body.id as string;
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const acai = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Açaí 500ml', precoCentavos: 2000 })
      .expect(201);
    const suco = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Suco', precoCentavos: 800 })
      .expect(201);
    const granola = await http()
      .post(`/restaurantes/meu/itens/${acai.body.id}/grupos`)
      .set('Authorization', dono)
      .send({
        nome: 'Extras',
        minimo: 0,
        maximo: 1,
        opcoes: [{ nome: 'Granola', precoCentavos: 300 }],
      })
      .expect(201);
    const granolaId = granola.body.adicionais[0].id as string;

    // Configuração: limites e tirar do programa.
    const item = (corpo: object) =>
      http().patch(`/restaurantes/meu/itens/${acai.body.id}`).set('Authorization', dono).send(corpo);
    await item({ fidelidadeMeta: 1 }).expect(400);
    await item({ fidelidadeMeta: 101 }).expect(400);
    await item({ fidelidadeMeta: 3 }).expect(200);
    const cardapio = await http().get(`/lojas/${id}/cardapio`).expect(200);
    expect(cardapio.body.semCategoria.find((i: { id: string }) => i.id === acai.body.id).fidelidadeMeta).toBe(3);

    const cliente = await entrar('27966660071', 'Cliente');
    const pedir = (itens: object[]) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({
          restauranteId: id,
          formaPagamento: 'debito',
          tipo: 'retirada',
          itens,
        })
        .expect(201);
    const concluir = async (pedidoId: string) => {
      for (const status of ['em_preparo', 'pronto', 'entregue']) {
        await http()
          .post(`/restaurantes/meu/pedidos/${pedidoId}/status`)
          .set('Authorization', dono)
          .send({ status })
          .expect(200);
      }
    };
    const saldo = async () =>
      (await http().get(`/lojas/${id}/fidelidade`).set('Authorization', cliente).expect(200)).body;

    // Compra 2 (ainda não entregue: não conta) + suco fora do programa.
    const p1 = await pedir([
      { itemId: acai.body.id, quantidade: 2 },
      { itemId: suco.body.id, quantidade: 1 },
    ]);
    expect((await saldo())[0]).toMatchObject({
      itemId: acai.body.id,
      meta: 3,
      progresso: 0,
      disponiveis: 0,
      aCaminho: 2,
    });
    await concluir(p1.body.id);
    expect(await saldo()).toEqual([
      expect.objectContaining({
        itemId: acai.body.id,
        progresso: 2,
        faltam: 1,
        disponiveis: 0,
        aCaminho: 0,
      }),
    ]);

    // Pedido cancelado não conta.
    const cancelado = await pedir([{ itemId: acai.body.id, quantidade: 5 }]);
    await http()
      .post(`/restaurantes/meu/pedidos/${cancelado.body.id}/status`)
      .set('Authorization', dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);

    const p2 = await pedir([{ itemId: acai.body.id, quantidade: 1 }]);
    expect(p2.body.totalCentavos).toBe(2000);
    await concluir(p2.body.id);
    expect((await saldo())[0]).toMatchObject({ progresso: 0, disponiveis: 1 });

    // "Minha fidelidade": o cliente vê o programa de todas as lojas.
    const minha = await http().get('/fidelidade').set('Authorization', cliente).expect(200);
    expect(minha.body).toEqual([
      expect.objectContaining({
        restauranteId: id,
        restaurante: 'Açaí da Praia',
        produtos: [expect.objectContaining({ itemId: acai.body.id, meta: 3, progresso: 0, disponiveis: 1 })],
      }),
    ]);

    // O cliente escolhe guardar o brinde para depois: paga normal e o brinde continua.
    const guardado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: id,
        formaPagamento: 'debito',
        tipo: 'retirada',
        itens: [{ itemId: acai.body.id, quantidade: 1 }],
        usarBrindes: [],
      })
      .expect(201);
    expect(guardado.body.totalCentavos).toBe(2000);
    expect((await saldo())[0]).toMatchObject({ disponiveis: 1 });
    await http()
      .post(`/restaurantes/meu/pedidos/${guardado.body.id}/status`)
      .set('Authorization', dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);

    // Escolhe usar o brinde (usarBrindes com o produto): 1 açaí grátis (paga só a granola) + 1 pago.
    const p3 = (
      await http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({
          restauranteId: id,
          formaPagamento: 'debito',
          tipo: 'retirada',
          itens: [{ itemId: acai.body.id, quantidade: 2, adicionais: [granolaId] }],
          usarBrindes: [acai.body.id],
        })
        .expect(201)
    ).body;
    const extra = 300;
    expect(p3.totalCentavos).toBe(2000 + extra + extra);
    expect(p3.itens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          quantidade: 1,
          brinde: false,
          precoUnitarioCentavos: 2000 + extra,
        }),
        expect.objectContaining({
          quantidade: 1,
          brinde: true,
          precoUnitarioCentavos: extra,
        }),
      ]),
    );
    // Já usado: não vale de novo no próximo pedido.
    expect((await saldo())[0]).toMatchObject({ disponiveis: 0 });
    const p4 = await pedir([{ itemId: acai.body.id, quantidade: 1 }]);
    expect(p4.body.totalCentavos).toBe(2000);

    // Painel: resumo do programa.
    const resumo = await http().get('/restaurantes/meu/fidelidade').set('Authorization', dono).expect(200);
    expect(resumo.body).toEqual([
      expect.objectContaining({
        itemId: acai.body.id,
        meta: 3,
        clientes: 1,
        brindesAUsar: 0,
        brindesUsados: 1,
      }),
    ]);

    // Tirar do programa.
    await item({ fidelidadeMeta: null }).expect(200);
    expect(await saldo()).toEqual([]);
  });

  it('pedido que fica de graça com o brinde não gera cobrança pelo app', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550072', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Café',
        cnpj: '11.444.777/0001-61',
        telefone: '27955550072',
        endereco: 'Rua A, 1',
      })
      .expect(201);
    const id = r.body.id as string;
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const cafe = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Café', precoCentavos: 500, fidelidadeMeta: 2 })
      .expect(201);
    const cliente = await entrar('27966660072', 'Cliente');
    const pedir = (formaPagamento: string, quantidade: number) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({
          restauranteId: id,
          formaPagamento,
          tipo: 'retirada',
          itens: [{ itemId: cafe.body.id, quantidade }],
        })
        .expect(201);
    const p = await pedir('debito', 2);
    for (const status of ['em_preparo', 'pronto', 'entregue']) {
      await http()
        .post(`/restaurantes/meu/pedidos/${p.body.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);
    }
    const gratis = await pedir('pix', 1);
    expect(gratis.body).toMatchObject({
      totalCentavos: 0,
      status: 'aceito',
      pagamento: null,
    });
  });
});
