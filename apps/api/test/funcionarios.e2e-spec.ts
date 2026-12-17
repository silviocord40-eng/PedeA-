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

describe('funcionários, garçom da mesa e comissão', () => {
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

  async function loja() {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27944440001', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', cnpj: '11.222.333/0001-81', telefone: '27944440001', endereco: 'Rua A, 1' })
      .expect(201);
    expect(r.body.comissaoGarcons).toBe(false);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', precoCentavos: 10000 })
      .expect(201);
    return { dono, itemId: item.body.id as string };
  }

  it('cadastra a equipe com cargos e valida a comissão', async () => {
    const { dono } = await loja();
    let n = 0;
    // Todo profissional precisa de celular e senha para entrar no painel.
    const f = (corpo: object) =>
      http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', dono)
        .send({ telefone: `279666600${String(++n).padStart(2, '0')}`, senha: 'segredo1', ...corpo });

    const ana = await f({ nome: 'Ana', cargo: 'garcom', comissaoPercentual: 10, telefone: '27955550001' }).expect(201);
    expect(ana.body).toMatchObject({
      nome: 'Ana',
      cargo: 'garcom',
      comissaoPercentual: 10,
      telefone: '+5527955550001',
    });
    await f({ nome: 'Beto', cargo: 'cozinheiro' }).expect(201);
    const bar = await f({ nome: 'Caio', cargo: 'outro', cargoDescricao: 'Barman' }).expect(201);
    expect(bar.body.cargoDescricao).toBe('Barman');

    await f({ nome: 'X', cargo: 'outro' }).expect(400); // falta o nome do cargo
    await f({ nome: 'X', cargo: 'piloto' }).expect(400);
    await f({ nome: 'X', cargo: 'cozinheiro', comissaoPercentual: 5 }).expect(400); // só garçom tem comissão
    await f({ nome: 'X', cargo: 'garcom', comissaoPercentual: 31 }).expect(400);
    await f({ nome: 'X', cargo: 'garcom', comissaoPercentual: 2.555 }).expect(400);
    await f({ nome: 'X', cargo: 'garcom', telefone: '123' }).expect(400);
    // Sem senha ou sem celular não cadastra: a senha do painel é obrigatória.
    await f({ nome: 'X', cargo: 'garcom', senha: undefined }).expect(400);
    await f({ nome: 'X', cargo: 'garcom', senha: '' }).expect(400);
    await f({ nome: 'X', cargo: 'garcom', telefone: undefined }).expect(400);
    // Também não dá para apagar a senha ou o celular depois.
    await http().patch(`/restaurantes/meu/funcionarios/${ana.body.id}`).set('Authorization', dono).send({ senha: null }).expect(400);
    await http().patch(`/restaurantes/meu/funcionarios/${ana.body.id}`).set('Authorization', dono).send({ telefone: null }).expect(400);

    // Deixou de ser garçom: perde a comissão.
    const mudou = await http()
      .patch(`/restaurantes/meu/funcionarios/${ana.body.id}`)
      .set('Authorization', dono)
      .send({ cargo: 'caixa' })
      .expect(200);
    expect(mudou.body).toMatchObject({ cargo: 'caixa', comissaoPercentual: null });

    await http().delete(`/restaurantes/meu/funcionarios/${bar.body.id}`).set('Authorization', dono).expect(204);
    const lista = await http().get('/restaurantes/meu/funcionarios').set('Authorization', dono).expect(200);
    expect(lista.body.map((x: { nome: string }) => x.nome)).toEqual(['Ana', 'Beto']);

    // Outro dono não mexe na equipe alheia.
    const outro = await entrar('27944440009', 'Outro');
    await http()
      .post('/restaurantes')
      .set('Authorization', outro)
      .send({ nome: 'Pastel', cnpj: '11.444.777/0001-61', telefone: '27944440009', endereco: 'Rua B' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/funcionarios/${ana.body.id}`)
      .set('Authorization', outro)
      .send({ nome: 'Z' })
      .expect(404);
  });

  it('garçom padrão da mesa, troca no pedido e comissão nas métricas', async () => {
    const { dono, itemId } = await loja();
    let n = 0;
    // Todo profissional precisa de celular e senha para entrar no painel.
    const f = (corpo: object) =>
      http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', dono)
        .send({ telefone: `279666600${String(++n).padStart(2, '0')}`, senha: 'segredo1', ...corpo });
    const ana = (await f({ nome: 'Ana', cargo: 'garcom', comissaoPercentual: 10 }).expect(201)).body.id as string;
    const bia = (await f({ nome: 'Bia', cargo: 'garcom', comissaoPercentual: 5 }).expect(201)).body.id as string;
    const beto = (await f({ nome: 'Beto', cargo: 'cozinheiro' }).expect(201)).body.id as string;

    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', dono)
      .send({ numero: '1' })
      .expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    // Sem as mesas distribuídas entre os garçons, a mesa não tem garçom.
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', dono)
      .send({ garcomId: ana })
      .expect(409);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ distribuirMesas: true }).expect(200);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', dono)
      .send({ garcomId: beto })
      .expect(400);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', dono)
      .send({ garcomId: ana })
      .expect(200);
    const mesas = await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200);
    expect(mesas.body[0].garcomId).toBe(ana);

    const pedir = (q: number) =>
      http()
        .post(`/mesas/${codigo}/pedidos`)
        .send({ itens: [{ itemId, quantidade: q }] })
        .expect(201);
    const metricas = () => http().get('/restaurantes/meu/metricas').set('Authorization', dono).expect(200);

    // Sem a chave de comissão ligada: o pedido tem garçom, mas não há comissão.
    const p0 = await pedir(1);
    expect(p0.body.garcom).toEqual({ id: ana, nome: 'Ana' });
    expect(p0.body.comissaoPontosBase).toBeUndefined(); // nunca vai para o cliente
    expect((await metricas()).body.comissoes).toBeNull();

    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ comissaoGarcons: true }).expect(200);
    const p1 = await pedir(2); // R$ 200, Ana 10% = R$ 20
    const p2 = await pedir(1); // R$ 100, troca para Bia 5% = R$ 5
    const pedidos = await http().get('/restaurantes/meu/pedidos').set('Authorization', dono).expect(200);
    expect(pedidos.body.find((p: { id: string }) => p.id === p1.body.id).garcom.nome).toBe('Ana');
    const trocado = await http()
      .post(`/restaurantes/meu/pedidos/${p2.body.id}/garcom`)
      .set('Authorization', dono)
      .send({ garcomId: bia })
      .expect(200);
    expect(trocado.body.garcom.nome).toBe('Bia');
    await http()
      .post(`/restaurantes/meu/pedidos/${p2.body.id}/garcom`)
      .set('Authorization', dono)
      .send({ garcomId: beto })
      .expect(400);

    // Mudar a porcentagem depois não reescreve o que já foi vendido.
    await http()
      .patch(`/restaurantes/meu/funcionarios/${ana}`)
      .set('Authorization', dono)
      .send({ comissaoPercentual: 50 / 2 })
      .expect(200);

    // Mesa sem garçom.
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', dono)
      .send({ garcomId: null })
      .expect(200);
    const p3 = await pedir(1);
    expect(p3.body.garcom).toBeNull();

    const c = (await metricas()).body.comissoes;
    expect(c.garcons).toEqual([
      // p0 foi antes de ligar a comissão: conta nas vendas da Ana, sem comissão.
      { garcomId: ana, nome: 'Ana', pedidos: 2, vendasCentavos: 30000, comissaoCentavos: 2000 },
      { garcomId: bia, nome: 'Bia', pedidos: 1, vendasCentavos: 10000, comissaoCentavos: 500 },
    ]);
    expect(c.totalCentavos).toBe(2500);
    expect(c.semGarcom).toEqual({ pedidos: 1, vendasCentavos: 10000 });

    // A Ana entra no painel e vê as comissões dela, pedido a pedido, e o total a receber.
    const login = await http().post('/auth/login').send({ telefone: '27966660001', senha: 'segredo1' }).expect(200);
    const anaToken = `Bearer ${login.body.token}`;
    const minhas = await http().get('/restaurantes/meu/minhas-comissoes').set('Authorization', anaToken).expect(200);
    expect(minhas.body).toMatchObject({
      ativa: true,
      nome: 'Ana',
      percentualAtual: 25,
      resumo: { pedidos: 2, vendasCentavos: 30000, totalCentavos: 2000 },
    });
    expect(minhas.body.comissoes.map((x: { pedidoId: string }) => x.pedidoId)).toEqual([p1.body.id, p0.body.id]);
    expect(minhas.body.comissoes[0]).toMatchObject({ mesa: '1', vendasCentavos: 20000, percentual: 10, comissaoCentavos: 2000 });
    expect(minhas.body.comissoes[1]).toMatchObject({ vendasCentavos: 10000, percentual: 0, comissaoCentavos: 0 });
    // Filtro de período: um dia antigo não tem nada.
    const vazio = await http()
      .get('/restaurantes/meu/minhas-comissoes?de=2020-01-01&ate=2020-01-31')
      .set('Authorization', anaToken)
      .expect(200);
    expect(vazio.body.resumo).toEqual({ pedidos: 0, vendasCentavos: 0, totalCentavos: 0 });
    // Só o garçom: o dono e o cozinheiro não usam esta tela.
    await http().get('/restaurantes/meu/minhas-comissoes').set('Authorization', dono).expect(403);
    const betoLogin = await http().post('/auth/login').send({ telefone: '27966660003', senha: 'segredo1' }).expect(200);
    await http()
      .get('/restaurantes/meu/minhas-comissoes')
      .set('Authorization', `Bearer ${betoLogin.body.token}`)
      .expect(403);

    // Desabilitada, a Bia não pode ser escolhida, mas continua nos relatórios.
    const desab = await http()
      .patch(`/restaurantes/meu/funcionarios/${bia}`)
      .set('Authorization', dono)
      .send({ habilitado: false })
      .expect(200);
    expect(desab.body.habilitado).toBe(false);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', dono)
      .send({ garcomId: bia })
      .expect(400);
    expect((await metricas()).body.comissoes.garcons.map((g: { nome: string }) => g.nome)).toEqual(['Ana', 'Bia']);

    // Removida, some dos relatórios.
    await http().delete(`/restaurantes/meu/funcionarios/${bia}`).set('Authorization', dono).expect(204);
    const depois = (await metricas()).body.comissoes;
    expect(depois.garcons.map((g: { nome: string }) => g.nome)).toEqual(['Ana']);
    expect(depois.totalCentavos).toBe(2000);
  });

  it('categoria desativada some do cardápio do cliente e seus itens não podem ser pedidos', async () => {
    const { dono } = await loja();
    const cat = await http()
      .post('/restaurantes/meu/categorias')
      .set('Authorization', dono)
      .send({ nome: 'Bebidas' })
      .expect(201);
    const suco = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Suco', precoCentavos: 900, categoriaId: cat.body.id })
      .expect(201);
    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', dono)
      .send({ numero: '1' })
      .expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    const meu = await http().get('/restaurantes/meu').set('Authorization', dono).expect(200);
    const publico = () => http().get(`/lojas/${meu.body.id}/cardapio`).expect(200);
    expect((await publico()).body.categorias.map((c: { nome: string }) => c.nome)).toEqual(['Bebidas']);

    const r = await http()
      .patch(`/restaurantes/meu/categorias/${cat.body.id}`)
      .set('Authorization', dono)
      .send({ ativa: false })
      .expect(200);
    expect(r.body.ativa).toBe(false);
    expect((await publico()).body.categorias).toEqual([]);
    await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: suco.body.id, quantidade: 1 }] })
      .expect(400);
    // O dono continua vendo a categoria no painel, para reativar.
    const painel = await http().get('/restaurantes/meu/cardapio').set('Authorization', dono).expect(200);
    expect(painel.body.categorias[0]).toMatchObject({ nome: 'Bebidas', ativa: false });

    await http()
      .patch(`/restaurantes/meu/categorias/${cat.body.id}`)
      .set('Authorization', dono)
      .send({ ativa: true })
      .expect(200);
    await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: suco.body.id, quantidade: 1 }] })
      .expect(201);
  });

  it('profissional com cargo de entregador aparece para despachar e sai quando desabilitado', async () => {
    const { dono } = await loja();
    const url = '/restaurantes/meu/funcionarios';
    await http().post(url).set('Authorization', dono).send({ nome: 'Beto', cargo: 'entregador' }).expect(400);
    const beto = await http()
      .post(url)
      .set('Authorization', dono)
      .send({ nome: 'Beto', cargo: 'entregador', telefone: '27955550001', senha: 'segredo1', marcaMoto: 'Honda', modeloMoto: 'CG 160' })
      .expect(201);
    expect(beto.body).toMatchObject({ cargo: 'entregador', marcaMoto: 'Honda', modeloMoto: 'CG 160' });
    let lista = (await http().get('/restaurantes/meu/entregadores').set('Authorization', dono).expect(200)).body;
    expect(lista).toEqual([expect.objectContaining({ nome: 'Beto', telefone: '+5527955550001', marcaMoto: 'Honda' })]);

    // Mesmo celular em outro entregador da equipe não pode.
    await http()
      .post(url)
      .set('Authorization', dono)
      .send({ nome: 'Outro', cargo: 'entregador', telefone: '27955550001', senha: 'segredo1' })
      .expect(409);

    // Editar o nome e a moto chega na lista de despacho.
    await http()
      .patch(`${url}/${beto.body.id}`)
      .set('Authorization', dono)
      .send({ nome: 'Roberto', modeloMoto: 'Fan 150' })
      .expect(200);
    lista = (await http().get('/restaurantes/meu/entregadores').set('Authorization', dono).expect(200)).body;
    expect(lista[0]).toMatchObject({ nome: 'Roberto', marcaMoto: 'Honda', modeloMoto: 'Fan 150' });

    await http().patch(`${url}/${beto.body.id}`).set('Authorization', dono).send({ habilitado: false }).expect(200);
    expect((await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body).toEqual([]);
    await http().patch(`${url}/${beto.body.id}`).set('Authorization', dono).send({ habilitado: true }).expect(200);
    expect((await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body).toHaveLength(1);

    // Virou garçom: sai da lista de entregadores.
    await http().patch(`${url}/${beto.body.id}`).set('Authorization', dono).send({ cargo: 'garcom' }).expect(200);
    expect((await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body).toEqual([]);
    await http().patch(`${url}/${beto.body.id}`).set('Authorization', dono).send({ cargo: 'entregador' }).expect(200);
    await http().delete(`${url}/${beto.body.id}`).set('Authorization', dono).expect(204);
    expect((await http().get('/restaurantes/meu/entregadores').set('Authorization', dono)).body).toEqual([]);
  });
});
