import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { eq } from 'drizzle-orm';
import { AppModule } from '../src/app.module.js';
import { DB } from '../src/db/db.js';
import { pedidos } from '../src/db/schema.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { type Estorno, GatewayPagamento, GatewaySimulado } from '../src/pagamentos/gateway.js';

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

describe('métricas', () => {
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
      .send({ nome: 'Moqueca', precoCentavos: 8990, custoCentavos: 4000 })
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

  it('faturamento, pedidos, produtos mais pedido e mais rentável, filtros e cancelados', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');

    // O custo não vai para o cliente.
    const publico = await http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    expect(JSON.stringify(publico.body)).not.toContain('custoCentavos');

    async function pedirDelivery(itens: unknown[], pagar = true) {
      const criado = await http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({ restauranteId: loja.lojaId, endereco: 'Rua Sete, 10', formaPagamento: 'pix', itens })
        .expect(201);
      if (pagar) await http().post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`).expect(200);
      return criado.body.id as string;
    }

    // 1) Delivery pago: Moqueca com pirão + 2 águas + entrega R$ 6 = R$ 108,90.
    await pedirDelivery([
      { itemId: loja.moquecaId, quantidade: 1, adicionais: [loja.pirao] },
      { itemId: loja.aguaId, quantidade: 2 },
    ]);
    // 2) Delivery que o cliente desistiu antes de pagar: não conta em nada.
    const desistiu = await pedirDelivery([{ itemId: loja.aguaId, quantidade: 1 }], false);
    await http().post(`/pedidos/${desistiu}/cancelar`).set('Authorization', cliente).expect(200);
    // 3) Delivery pago e cancelado pelo restaurante: conta como cancelado, não como venda.
    const recusado = await pedirDelivery([{ itemId: loja.aguaId, quantidade: 5 }]);
    await http()
      .post(`/restaurantes/meu/pedidos/${recusado}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);
    // 4) Mesa: 2 moquecas com arroz = R$ 179,80.
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', loja.dono).send({ numero: '1' }).expect(201);
    const cardapio = await http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    const arroz = cardapio.body.semCategoria
      .find((i: { nome: string }) => i.nome === 'Moqueca')
      .grupos[0].adicionais.find((a: { nome: string }) => a.nome === 'Arroz').id;
    await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ itens: [{ itemId: loja.moquecaId, quantidade: 2, adicionais: [arroz] }] })
      .expect(201);

    const m = await http().get('/restaurantes/meu/metricas').set('Authorization', loja.dono).expect(200);
    expect(m.body.resumo).toMatchObject({
      pedidos: 2,
      faturamentoCentavos: 10890 + 17980,
      taxasEntregaCentavos: 600,
      ticketMedioCentavos: Math.round((10890 + 17980) / 2),
      itensVendidos: 5,
      cancelados: 1,
      custoCentavos: 3 * 4000,
      lucroCentavos: 9490 + 17980 - 12000,
      itensSemCusto: 2,
      maisPedido: { nome: 'Moqueca', quantidade: 3 },
      maisRentavel: { nome: 'Moqueca', lucroCentavos: 9490 + 17980 - 12000 },
    });
    expect(m.body.porDia).toHaveLength(30);
    expect(m.body.porDia.at(-1)).toMatchObject({ pedidos: 2, faturamentoCentavos: 28870 });
    const moqueca = m.body.produtos.find((p: { nome: string }) => p.nome === 'Moqueca');
    expect(moqueca).toMatchObject({ quantidade: 3, pedidos: 2, faturamentoCentavos: 27470, lucroCentavos: 15470 });
    expect(moqueca.margemPercentual).toBeCloseTo(56.3, 1);
    expect(m.body.produtos.find((p: { nome: string }) => p.nome === 'Água')).toMatchObject({ quantidade: 2, lucroCentavos: null });
    expect(m.body.porModo).toEqual({
      delivery: { pedidos: 1, faturamentoCentavos: 10890 },
      mesa: { pedidos: 1, faturamentoCentavos: 17980 },
    });
    expect(m.body.porPagamento).toMatchObject({ pix: { pedidos: 1 }, no_local: { pedidos: 1 } });

    const soMesa = await http().get('/restaurantes/meu/metricas?modo=mesa').set('Authorization', loja.dono).expect(200);
    expect(soMesa.body.resumo).toMatchObject({ pedidos: 1, faturamentoCentavos: 17980, cancelados: 0 });
    // Filtrado por mesa: só a mesa, e o faturamento de cada mesa.
    expect(soMesa.body.porModo).toEqual({ mesa: { pedidos: 1, faturamentoCentavos: 17980 } });
    expect(soMesa.body.porMesa).toEqual([{ mesaId: mesa.body.id, numero: '1', pedidos: 1, faturamentoCentavos: 17980 }]);
    expect(m.body.porMesa).toHaveLength(1);

    // Filtrado por delivery: nada de mesa.
    const soDelivery = await http().get('/restaurantes/meu/metricas?modo=delivery').set('Authorization', loja.dono).expect(200);
    expect(soDelivery.body.resumo).toMatchObject({ pedidos: 1, faturamentoCentavos: 10890, cancelados: 1 });
    expect(soDelivery.body.porModo).toEqual({ delivery: { pedidos: 1, faturamentoCentavos: 10890 } });
    expect(soDelivery.body.porMesa).toEqual([]);
    expect(Object.keys(soDelivery.body.porPagamento)).toEqual(['pix']);

    const passado = await http()
      .get('/restaurantes/meu/metricas?de=2020-01-01&ate=2020-01-31')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(passado.body.resumo.pedidos).toBe(0);
    expect(passado.body.porDia).toHaveLength(31);

    await http().get('/restaurantes/meu/metricas?de=ontem').set('Authorization', loja.dono).expect(400);
    await http().get('/restaurantes/meu/metricas?de=2026-12-10&ate=2026-12-01').set('Authorization', loja.dono).expect(400);
    await http().get('/restaurantes/meu/metricas?de=2020-01-01&ate=2026-01-01').set('Authorization', loja.dono).expect(400);
    await http().get('/restaurantes/meu/metricas').set('Authorization', cliente).expect(404);
  });

  it('avaliações dos clientes: média, notas de 0 a 10, NPS, por dia e as últimas', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Maria');
    const db = app.get(DB);

    async function pedirDelivery() {
      const criado = await http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({ restauranteId: loja.lojaId, endereco: 'Rua Sete, 10', formaPagamento: 'pix', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
        .expect(201);
      await http().post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`).expect(200);
      return criado.body.id as string;
    }
    const avaliar = (id: string, nota: number, observacao: string | null, avaliadoEm = new Date()) =>
      db.update(pedidos).set({ avaliacaoNota: nota, avaliacaoObservacao: observacao, avaliadoEm }).where(eq(pedidos.id, id));

    const vazio = await http().get('/restaurantes/meu/avaliacoes').set('Authorization', loja.dono).expect(200);
    expect(vazio.body.resumo).toMatchObject({ avaliacoes: 0, media: null, nps: null });
    expect(vazio.body.distribuicao).toHaveLength(11);
    expect(vazio.body.porDia).toHaveLength(30);

    const a = await pedirDelivery();
    const b = await pedirDelivery();
    const c = await pedirDelivery();
    const d = await pedirDelivery();
    const semNota = await pedirDelivery();
    await avaliar(a, 10, 'Chegou quentinho e bem embalado!');
    await avaliar(b, 9, null);
    await avaliar(c, 7, 'Demorou um pouco');
    await avaliar(d, 3, 'Veio frio', new Date(Date.parse('2020-01-15T15:00:00Z')));

    const r = await http().get('/restaurantes/meu/avaliacoes').set('Authorization', loja.dono).expect(200);
    expect(r.body.resumo).toEqual({
      avaliacoes: 3,
      media: 8.7,
      promotores: 2,
      neutros: 1,
      detratores: 0,
      nps: 67,
      comComentario: 2,
    });
    expect(r.body.distribuicao.map((x: { quantidade: number }) => x.quantidade)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1]);
    expect(r.body.porDia.at(-1)).toMatchObject({ avaliacoes: 3, media: 8.7 });
    expect(r.body.porModo).toEqual({ delivery: { avaliacoes: 3, media: 8.7 } });
    expect(r.body.ultimas).toHaveLength(3);
    expect(r.body.ultimas.find((u: { pedidoId: string }) => u.pedidoId === a)).toMatchObject({
      numero: a.slice(0, 4).toUpperCase(),
      nota: 10,
      observacao: 'Chegou quentinho e bem embalado!',
      cliente: 'Maria',
      modo: 'delivery',
    });
    expect(r.body.ultimas.some((u: { pedidoId: string }) => u.pedidoId === semNota)).toBe(false);

    const antigo = await http()
      .get('/restaurantes/meu/avaliacoes?de=2020-01-01&ate=2020-01-31')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(antigo.body.resumo).toMatchObject({ avaliacoes: 1, media: 3, detratores: 1, nps: -100 });

    const soMesa = await http().get('/restaurantes/meu/avaliacoes?modo=mesa').set('Authorization', loja.dono).expect(200);
    expect(soMesa.body.resumo.avaliacoes).toBe(0);

    await http().get('/restaurantes/meu/avaliacoes?modo=xpto').set('Authorization', loja.dono).expect(400);
    await http().get('/restaurantes/meu/avaliacoes').set('Authorization', cliente).expect(404);
  });
});
