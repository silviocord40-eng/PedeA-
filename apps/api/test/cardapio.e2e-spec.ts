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

describe('cardápio', () => {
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
    const codigo = sms.ultimo.get(`+55${celular}`);
    const res = await http().post('/auth/entrar').send({ telefone: celular, codigo, nome }).expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function lojaAprovada(celular: string, cnpj: string) {
    const dono = await entrar(celular, 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca da Praia', cnpj, telefone: celular, endereco: 'Praia da Costa' })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http().post(`/admin/restaurantes/${loja.body.id}/aprovar`).set('Authorization', admin).expect(200);
    return { dono, lojaId: loja.body.id as string };
  }

  it('monta categorias, itens e adicionais, e o cliente vê só o que está disponível', async () => {
    const { dono, lojaId } = await lojaAprovada('27998887766', '11.222.333/0001-81');

    const pratos = await http()
      .post('/restaurantes/meu/categorias')
      .set('Authorization', dono)
      .send({ nome: 'Pratos' })
      .expect(201);
    const bebidas = await http()
      .post('/restaurantes/meu/categorias')
      .set('Authorization', dono)
      .send({ nome: 'Bebidas' })
      .expect(201);
    expect(bebidas.body.ordem).toBe(1);

    const moqueca = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca capixaba', precoCentavos: 8990, categoriaId: pratos.body.id, descricao: 'Serve 2' })
      .expect(201);
    const suco = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Suco de caju', precoCentavos: 900, categoriaId: bebidas.body.id })
      .expect(201);

    await http()
      .post(`/restaurantes/meu/itens/${moqueca.body.id}/grupos`)
      .set('Authorization', dono)
      .send({
        nome: 'Acompanhamento',
        minimo: 1,
        maximo: 1,
        opcoes: [{ nome: 'Arroz' }, { nome: 'Pirão', precoCentavos: 500 }],
      })
      .expect(201);

    // Suco esgotou: o restaurante pausa o item.
    await http()
      .patch(`/restaurantes/meu/itens/${suco.body.id}`)
      .set('Authorization', dono)
      .send({ disponivel: false })
      .expect(200);

    const meu = await http().get('/restaurantes/meu/cardapio').set('Authorization', dono).expect(200);
    expect(meu.body.categorias.map((c: { nome: string }) => c.nome)).toEqual(['Pratos', 'Bebidas']);
    expect(meu.body.categorias[1].itens[0]).toMatchObject({ nome: 'Suco de caju', disponivel: false });

    const publico = await http().get(`/lojas/${lojaId}/cardapio`).expect(200);
    expect(publico.body.restaurante.nome).toBe('Moqueca da Praia');
    expect(publico.body.categorias).toHaveLength(1);
    const item = publico.body.categorias[0].itens[0];
    expect(item).toMatchObject({ nome: 'Moqueca capixaba', precoCentavos: 8990 });
    expect(item.grupos[0].adicionais.map((a: { nome: string }) => a.nome)).toEqual(['Arroz', 'Pirão']);
  });

  it('apagar a categoria deixa os itens sem categoria', async () => {
    const { dono } = await lojaAprovada('27998887766', '11.222.333/0001-81');
    const cat = await http().post('/restaurantes/meu/categorias').set('Authorization', dono).send({ nome: 'Doces' });
    await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Pudim', precoCentavos: 1200, categoriaId: cat.body.id })
      .expect(201);
    await http().delete(`/restaurantes/meu/categorias/${cat.body.id}`).set('Authorization', dono).expect(204);
    const meu = await http().get('/restaurantes/meu/cardapio').set('Authorization', dono).expect(200);
    expect(meu.body.categorias).toHaveLength(0);
    expect(meu.body.semCategoria[0].nome).toBe('Pudim');
  });

  it('valida preço, foto e limites dos adicionais', async () => {
    const { dono } = await lojaAprovada('27998887766', '11.222.333/0001-81');
    await http().post('/restaurantes/meu/itens').set('Authorization', dono).send({ nome: 'X' }).expect(400);
    await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X', precoCentavos: 10.5 })
      .expect(400);
    await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X', precoCentavos: 100, fotoUrl: 'http://inseguro.com/a.jpg' })
      .expect(400);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X', precoCentavos: 100 })
      .expect(201);
    await http()
      .post(`/restaurantes/meu/itens/${item.body.id}/grupos`)
      .set('Authorization', dono)
      .send({ nome: 'Extras', minimo: 3, maximo: 2, opcoes: [{ nome: 'Queijo' }] })
      .expect(400);
  });

  it('um restaurante não mexe no cardápio de outro', async () => {
    const a = await lojaAprovada('27998887766', '11.222.333/0001-81');
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', a.dono)
      .send({ nome: 'Moqueca', precoCentavos: 8990 })
      .expect(201);

    const outro = await entrar('27997776655', 'Outro dono');
    await http()
      .post('/restaurantes')
      .set('Authorization', outro)
      .send({ nome: 'Outra', cnpj: '45.723.174/0001-10', telefone: '27997776655', endereco: 'Centro' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/itens/${item.body.id}`)
      .set('Authorization', outro)
      .send({ disponivel: false })
      .expect(404);
    await http().delete(`/restaurantes/meu/itens/${item.body.id}`).set('Authorization', outro).expect(404);
  });

  it('cardápio público só aparece para loja aprovada', async () => {
    const dono = await entrar('27998887766', 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Pendente', cnpj: '11.222.333/0001-81', telefone: '27998887766', endereco: 'Centro' })
      .expect(201);
    await http().get(`/lojas/${loja.body.id}/cardapio`).expect(404);
    await http().get('/lojas/nao-e-um-id/cardapio').expect(404);
  });
});
