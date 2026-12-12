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

describe('painel da cozinha', () => {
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

  it('a função só com o painel da cozinha vê a fila, começa o preparo e marca como pronto, e nada mais', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550081', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Cantina da Prainha', cnpj: '11.222.333/0001-81', telefone: '27955550081', endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const cat = await http().post('/restaurantes/meu/categorias').set('Authorization', dono).send({ nome: 'Massas' }).expect(201);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Lasanha', precoCentavos: 4500, categoriaId: cat.body.id })
      .expect(201);
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '12' }).expect(201);
    const codigo = String(mesa.body.link).split('/mesa/')[1];

    // O cozinheiro tem a cozinha por padrão; o dono deixa só a cozinha para ele.
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Rita', cargo: 'cozinheiro', telefone: '27911110081', senha: 'segredo1' })
      .expect(201);
    const entrou = await http().post('/auth/login').send({ telefone: '27911110081', senha: 'segredo1' }).expect(200);
    const cozinha = `Bearer ${entrou.body.token}`;
    let meu = await http().get('/restaurantes/meu').set('Authorization', cozinha).expect(200);
    expect(meu.body.acesso.areas).toEqual(['pedidos', 'cozinha']);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { cozinheiro: ['cozinha'] } })
      .expect(200);
    meu = await http().get('/restaurantes/meu').set('Authorization', cozinha).expect(200);
    expect(meu.body.acesso.areas).toEqual(['cozinha']);

    const pedido = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: item.body.id, quantidade: 2, observacao: 'sem cebola' }], nome: 'Bia' })
      .expect(201);
    const mudar = (quem: string, status: string) =>
      http().post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`).set('Authorization', quem).send({ status });

    // Antes do aceite, a cozinha não vê o pedido; aceitar é com quem cuida dos pedidos.
    expect((await http().get('/restaurantes/meu/pedidos').set('Authorization', cozinha).expect(200)).body).toEqual([]);
    await mudar(cozinha, 'aceito').expect(403);
    await mudar(dono, 'aceito').expect(200);

    // A cozinha vê a fila com o número da mesa e desde quando o pedido está no status atual.
    let fila = (await http().get('/restaurantes/meu/pedidos').set('Authorization', cozinha).expect(200)).body;
    expect(fila).toHaveLength(1);
    expect(fila[0].mesaNumero).toBe('12');
    expect(fila[0].itens[0]).toMatchObject({ nome: 'Lasanha', quantidade: 2, observacao: 'sem cebola' });
    const aceitoEm = new Date(fila[0].statusDesde).getTime();
    expect(aceitoEm).toBeGreaterThanOrEqual(new Date(fila[0].criadoEm).getTime());

    // Com o pedido na cozinha, quem cuida só dos pedidos (o garçom) não começa o preparo nem marca como pronto.
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Leo', cargo: 'garcom', telefone: '27922220081', senha: 'segredo1' })
      .expect(201);
    const garcom = `Bearer ${(await http().post('/auth/login').send({ telefone: '27922220081', senha: 'segredo1' }).expect(200)).body.token}`;
    await mudar(garcom, 'em_preparo').expect(403);

    await mudar(cozinha, 'em_preparo').expect(200);
    await mudar(garcom, 'pronto').expect(403);
    fila = (await http().get('/restaurantes/meu/pedidos').set('Authorization', cozinha).expect(200)).body;
    expect(fila[0].status).toBe('em_preparo');
    expect(new Date(fila[0].statusDesde).getTime()).toBeGreaterThanOrEqual(aceitoEm);
    await mudar(cozinha, 'pronto').expect(200);
    // Pronto sai da cozinha; quem cuida dos pedidos continua vendo.
    expect((await http().get('/restaurantes/meu/pedidos').set('Authorization', cozinha).expect(200)).body).toEqual([]);
    fila = (await http().get('/restaurantes/meu/pedidos').set('Authorization', dono).expect(200)).body;
    expect(fila[0].status).toBe('pronto');

    // Servir, cancelar e o resto do painel continuam fora do alcance da cozinha.
    await mudar(cozinha, 'servido').expect(403);
    await mudar(cozinha, 'cancelado').expect(403);
    await http().get('/restaurantes/meu/mesas').set('Authorization', cozinha).expect(403);
    await mudar(dono, 'servido').expect(200);
  });

  it('o cadastro de mesas fica com quem tem acesso a Minha loja; quem tem só Mesas vê as mesas, mas não cria nem remove', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550082', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Bar do Porto', cnpj: '11.222.333/0001-81', telefone: '27955550082', endereco: 'Rua B, 2' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Gil', cargo: 'garcom', telefone: '27911110082', senha: 'segredo1' })
      .expect(201);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { garcom: ['mesas'] } })
      .expect(200);
    const garcom = `Bearer ${(await http().post('/auth/login').send({ telefone: '27911110082', senha: 'segredo1' }).expect(200)).body.token}`;

    await http().post('/restaurantes/meu/mesas').set('Authorization', garcom).send({ numero: '1' }).expect(403);
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '1' }).expect(201);
    expect((await http().get('/restaurantes/meu/mesas').set('Authorization', garcom).expect(200)).body).toHaveLength(1);
    await http().delete(`/restaurantes/meu/mesas/${mesa.body.id}`).set('Authorization', garcom).expect(403);

    // Com acesso a Minha loja, o profissional cadastra e remove mesas.
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { garcom: ['loja'] } })
      .expect(200);
    const nova = await http().post('/restaurantes/meu/mesas').set('Authorization', garcom).send({ numero: '2' }).expect(201);
    expect(nova.body.qrCodePng).toMatch(/^data:image\/png/);
    expect((await http().get('/restaurantes/meu/mesas').set('Authorization', garcom).expect(200)).body).toHaveLength(2);
    await http().delete(`/restaurantes/meu/mesas/${nova.body.id}`).set('Authorization', garcom).expect(204);
  });
});
