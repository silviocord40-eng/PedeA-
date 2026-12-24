import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { DB, type Db } from '../src/db/db.js';
import { assinaturas } from '../src/db/schema.js';
import { type Estorno, GatewayPagamento, GatewaySimulado } from '../src/pagamentos/gateway.js';
import { eq } from 'drizzle-orm';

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

describe('painel do administrador', () => {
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
  async function cadastrar(celular: string, nome: string, cnpj: string, cidade?: string, uf?: string) {
    const dono = await entrar(celular, `Dono ${nome}`);
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome, cnpj, telefone: celular, endereco: 'Rua A, 1', cidade, uf })
      .expect(201);
    return { dono, id: r.body.id as string };
  }

  it('assinantes por situação, receita, estado e cidade, pedidos da plataforma e filtros', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const a = await cadastrar('27911110001', 'Moqueca VV', '11.222.333/0001-81'); // padrão: Vila Velha/ES
    const b = await cadastrar('27911110002', 'Pastel Vitória', '11.444.777/0001-61', 'Vitória', 'es');
    const c = await cadastrar('11911110003', 'Pizza SP', '45.997.418/0001-53', 'São Paulo', 'SP');
    const d = await cadastrar('27911110004', 'Recusado', '19.131.243/0001-97', 'Serra', 'ES');
    const outro = await entrar('27911110005', 'Outro');
    await http()
      .post('/restaurantes')
      .set('Authorization', outro)
      .send({ nome: 'X', cnpj: '33.000.167/0001-01', telefone: '27911110005', endereco: 'R', uf: 'XX' })
      .expect(400);

    for (const r of [a, b]) await http().post(`/admin/restaurantes/${r.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().post(`/admin/restaurantes/${d.id}/recusar`).set('Authorization', admin).expect(200);

    // B já virou assinante: teste acabou e pagou até o mês que vem.
    const db = app.get<Db>(DB);
    const dia = 24 * 60 * 60 * 1000;
    await db
      .update(assinaturas)
      .set({ testeIniciadoEm: new Date(Date.now() - 40 * dia), pagoAte: new Date(Date.now() + 20 * dia) })
      .where(eq(assinaturas.restauranteId, b.id));
    // A está no fim do teste (vence em 2 dias).
    await db.update(assinaturas).set({ testeIniciadoEm: new Date(Date.now() - 28 * dia) }).where(eq(assinaturas.restauranteId, a.id));

    // Um pedido de mesa em A.
    await http().patch('/restaurantes/meu').set('Authorization', a.dono).send({ aberto: true }).expect(200);
    const item = await http().post('/restaurantes/meu/itens').set('Authorization', a.dono).send({ nome: 'Moqueca', precoCentavos: 8990 }).expect(201);
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', a.dono).send({ numero: '1' }).expect(201);
    await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ itens: [{ itemId: item.body.id, quantidade: 2 }] })
      .expect(201);

    const p = await http().get('/admin/painel').set('Authorization', admin).expect(200);
    expect(p.body.restaurantes).toMatchObject({ total: 4, pendentes: 1, aprovados: 2, recusados: 1, abertosAgora: 1 });
    expect(p.body.assinaturas.porStatus).toEqual({ aguardando_aprovacao: 1, teste: 1, ativa: 1, carencia: 0, bloqueada: 0 });
    expect(p.body.assinaturas).toMatchObject({ pagantes: 1, receitaMensalCentavos: 8900 });
    expect(p.body.assinaturas.testesVencendo).toEqual([expect.objectContaining({ nome: 'Moqueca VV' })]);
    expect(p.body.porLocal).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uf: 'ES', cidade: 'Vila Velha', restaurantes: 1, emTeste: 1 }),
        expect.objectContaining({ uf: 'ES', cidade: 'Vitória', restaurantes: 1, assinantes: 1 }),
        expect.objectContaining({ uf: 'SP', cidade: 'São Paulo', restaurantes: 1 }),
      ]),
    );
    expect(p.body.porLocal).toHaveLength(3); // o recusado não entra
    expect(p.body.cadastrosPorMes).toHaveLength(6);
    expect(p.body.cadastrosPorMes.at(-1).cadastros).toBe(4);
    expect(p.body.plataforma).toMatchObject({ pedidos: 1, faturamentoCentavos: 17980, pedidosMesa: 1 });
    expect(p.body.topRestaurantes[0]).toMatchObject({ nome: 'Moqueca VV', faturamentoCentavos: 17980 });
    expect(p.body.estados).toEqual(['ES', 'SP']);

    const es = await http().get('/admin/painel?uf=ES&cidade=vitoria').set('Authorization', admin).expect(200);
    expect(es.body.restaurantes.total).toBe(1);
    expect(es.body.assinaturas.pagantes).toBe(1);

    const lista = await http().get('/admin/restaurantes?status=ativa').set('Authorization', admin).expect(200);
    expect(lista.body).toEqual([expect.objectContaining({ nome: 'Pastel Vitória', cidade: 'Vitória', uf: 'ES' })]);
    expect((await http().get('/admin/restaurantes?uf=SP').set('Authorization', admin)).body).toHaveLength(1);
    await http().get('/admin/restaurantes?status=xyz').set('Authorization', admin).expect(400);
    await http().get('/admin/painel?uf=Espirito').set('Authorization', admin).expect(400);
    await http().get('/admin/painel').set('Authorization', c.dono).expect(403);
  });
});
