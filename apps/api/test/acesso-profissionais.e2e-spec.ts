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

describe('acesso dos profissionais com senha e permissões por função', () => {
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

  async function login(telefone: string, senha: string) {
    const r = await http().post('/auth/login').send({ telefone, senha });
    return r;
  }

  it('o garçom entra com a senha dele e só acessa o que a função permite', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja('27955550041', 'Guloso Burguer', '11.222.333/0001-81');
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);

    // Sem celular não dá para criar acesso; senha curta também não.
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Ana', cargo: 'garcom', senha: 'segredo1' })
      .expect(400);
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Ana', cargo: 'garcom', telefone: '27911110041', senha: '123' })
      .expect(400);
    const ana = await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Ana', cargo: 'garcom', telefone: '27911110041', senha: 'segredo1' })
      .expect(201);
    expect(ana.body.temAcesso).toBe(true);

    const entrou = await login('27911110041', 'segredo1');
    expect(entrou.status).toBe(200);
    expect(entrou.body.usuario.papel).toBe('funcionario');
    const garcom = `Bearer ${entrou.body.token}`;

    const meu = await http().get('/restaurantes/meu').set('Authorization', garcom).expect(200);
    expect(meu.body.nome).toBe('Guloso Burguer');
    expect(meu.body.acesso).toEqual({ dono: false, funcionarioId: expect.any(String), cargo: 'garcom', nome: 'Ana', areas: ['pedidos', 'mesas'] });

    await http().get('/restaurantes/meu/pedidos').set('Authorization', garcom).expect(200);
    await http().get('/restaurantes/meu/mesas').set('Authorization', garcom).expect(200);
    await http().get('/restaurantes/meu/cardapio').set('Authorization', garcom).expect(403);
    await http().get('/restaurantes/meu/metricas').set('Authorization', garcom).expect(403);
    await http().patch('/restaurantes/meu').set('Authorization', garcom).send({ aberto: true }).expect(403);
    // Cadastro da equipe e permissões: só o dono.
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', garcom)
      .send({ nome: 'Beto', cargo: 'caixa' })
      .expect(403);

    // O dono libera o cardápio para os garçons e tira as mesas.
    const r = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { garcom: ['pedidos', 'cardapio'] } })
      .expect(200);
    expect(r.body.permissoesCargos.garcom).toEqual(['pedidos', 'cardapio']);
    await http().get('/restaurantes/meu/cardapio').set('Authorization', garcom).expect(200);
    await http().get('/restaurantes/meu/mesas').set('Authorization', garcom).expect(403);

    // Mesmo com o cardápio, o programa de fidelidade é só do dono.
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', garcom)
      .send({ nome: 'Suco', precoCentavos: 800 })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/itens/${item.body.id}`)
      .set('Authorization', garcom)
      .send({ precoCentavos: 900 })
      .expect(200);
    await http()
      .patch(`/restaurantes/meu/itens/${item.body.id}`)
      .set('Authorization', garcom)
      .send({ fidelidadeMeta: 10 })
      .expect(403);
    await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', garcom)
      .send({ nome: 'Açaí', precoCentavos: 2000, fidelidadeMeta: 10 })
      .expect(403);
    await http().get('/restaurantes/meu/fidelidade').set('Authorization', garcom).expect(403);
    await http()
      .patch(`/restaurantes/meu/itens/${item.body.id}`)
      .set('Authorization', dono)
      .send({ fidelidadeMeta: 10 })
      .expect(200);
    await http().get('/restaurantes/meu/fidelidade').set('Authorization', dono).expect(200);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', garcom)
      .send({ permissoesCargos: { garcom: ['relatorios'] } })
      .expect(403);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { garcom: ['voar'] } })
      .expect(400);

    // Desabilitada, a Ana não entra no painel; habilitada de novo, volta a entrar.
    const mudarAna = (habilitado: boolean) =>
      http()
        .patch(`/restaurantes/meu/funcionarios/${ana.body.id}`)
        .set('Authorization', dono)
        .send({ habilitado })
        .expect(200);
    await mudarAna(false);
    const bloqueada = await http().get('/restaurantes/meu/pedidos').set('Authorization', garcom).expect(403);
    expect(bloqueada.body.message).toContain('desabilitado');
    await mudarAna(true);
    await http().get('/restaurantes/meu/pedidos').set('Authorization', garcom).expect(200);

    // Ao remover a Ana, ela perde o acesso.
    await http().delete(`/restaurantes/meu/funcionarios/${ana.body.id}`).set('Authorization', dono).expect(204);
    expect((await login('27911110041', 'segredo1')).status).toBe(401);
    await http().get('/restaurantes/meu/pedidos').set('Authorization', garcom).expect(404);
  });

  it('não usa o celular de outro restaurante para dar acesso', async () => {
    const a = await loja('27955550042', 'Casa A', '11.222.333/0001-81');
    await loja('27955550043', 'Casa B', '11.444.777/0001-61');
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', a.dono)
      .send({ nome: 'Dono da B', cargo: 'gerente', telefone: '27955550043', senha: 'segredo1' })
      .expect(409);
  });

  it('o dono cria funções, escolhe os acessos e não exclui uma função em uso', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja('27955550051', 'Bar do Zé', '11.222.333/0001-81');
    await http().post(`/admin/restaurantes/${id}/aprovar`).set('Authorization', admin).expect(200);

    const criou = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ funcoes: [{ nome: 'Barman', areas: ['pedidos', 'cardapio'] }] })
      .expect(200);
    const barman = criou.body.funcoes[0];
    expect(barman).toMatchObject({ nome: 'Barman', areas: ['pedidos', 'cardapio'] });
    expect(barman.id).toBeTruthy();
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ funcoes: [{ nome: 'Caixa 2' }, { nome: 'caixa 2' }] })
      .expect(400);

    const rui = await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Rui', cargo: 'outro', funcaoId: barman.id, telefone: '27911110051', senha: 'segredo1' })
      .expect(201);
    expect(rui.body).toMatchObject({ cargo: 'outro', cargoDescricao: 'Barman', funcaoId: barman.id });

    const entrou = await login('27911110051', 'segredo1');
    const barmanToken = `Bearer ${entrou.body.token}`;
    const meu = await http().get('/restaurantes/meu').set('Authorization', barmanToken).expect(200);
    expect(meu.body.acesso.areas).toEqual(['pedidos', 'cardapio']);
    await http().get('/restaurantes/meu/cardapio').set('Authorization', barmanToken).expect(200);
    await http().get('/restaurantes/meu/mesas').set('Authorization', barmanToken).expect(403);
    // Só o dono mexe nas funções.
    await http().patch('/restaurantes/meu').set('Authorization', barmanToken).send({ funcoes: [] }).expect(403);

    // Renomear e mudar os acessos vale na hora para quem tem a função.
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ funcoes: [{ id: barman.id, nome: 'Bartender', areas: ['mesas'] }] })
      .expect(200);
    const depois = await http().get('/restaurantes/meu').set('Authorization', barmanToken).expect(200);
    expect(depois.body.acesso.areas).toEqual(['mesas']);
    const equipe = await http().get('/restaurantes/meu/funcionarios').set('Authorization', dono).expect(200);
    expect(equipe.body[0].cargoDescricao).toBe('Bartender');

    // Em uso, não exclui; depois de trocar a função do Rui, exclui.
    const negado = await http().patch('/restaurantes/meu').set('Authorization', dono).send({ funcoes: [] }).expect(400);
    expect(negado.body.message).toContain('Rui');
    await http()
      .patch(`/restaurantes/meu/funcionarios/${rui.body.id}`)
      .set('Authorization', dono)
      .send({ cargo: 'caixa', funcaoId: null })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ funcoes: [] }).expect(200);
  });

  it('o dono escolhe acessos só para um profissional, por cima da função', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const { dono, id } = await loja(
      '27955550052',
      'Cantina da Lu',
      '11.222.333/0001-81',
    );
    await http()
      .post(`/admin/restaurantes/${id}/aprovar`)
      .set('Authorization', admin)
      .expect(200);

    const bia = await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({
        nome: 'Bia',
        cargo: 'garcom',
        telefone: '27911110052',
        senha: 'segredo1',
        areas: ['pedidos', 'caixa'],
      })
      .expect(201);
    expect(bia.body).toMatchObject({
      areas: ['pedidos', 'caixa'],
      acessos: ['pedidos', 'caixa'],
    });

    const token = `Bearer ${(await login('27911110052', 'segredo1')).body.token}`;
    const meu = await http()
      .get('/restaurantes/meu')
      .set('Authorization', token)
      .expect(200);
    expect(meu.body.acesso.areas).toEqual(['pedidos', 'caixa']);
    await http()
      .get('/restaurantes/meu/mesas')
      .set('Authorization', token)
      .expect(403);

    await http()
      .patch(`/restaurantes/meu/funcionarios/${bia.body.id}`)
      .set('Authorization', dono)
      .send({ areas: ['nada'] })
      .expect(400);

    // Mudar outro dado não mexe nos acessos dela.
    const editada = await http()
      .patch(`/restaurantes/meu/funcionarios/${bia.body.id}`)
      .set('Authorization', dono)
      .send({ endereco: 'Rua A, 10' })
      .expect(200);
    expect(editada.body.areas).toEqual(['pedidos', 'caixa']);

    // null volta para os acessos da função (garçom: pedidos e mesas).
    const voltou = await http()
      .patch(`/restaurantes/meu/funcionarios/${bia.body.id}`)
      .set('Authorization', dono)
      .send({ areas: null })
      .expect(200);
    expect(voltou.body).toMatchObject({
      areas: null,
      acessos: ['pedidos', 'mesas'],
    });
    const depois = await http()
      .get('/restaurantes/meu')
      .set('Authorization', token)
      .expect(200);
    expect(depois.body.acesso.areas).toEqual(['pedidos', 'mesas']);
  });
});
