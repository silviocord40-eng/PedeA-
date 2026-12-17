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

describe('login com celular e senha', () => {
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

  const codigo = async (celular: string) => {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    return sms.ultimo.get(`+55${celular}`)!;
  };

  it('cadastre-se confirma o celular, login com senha e nada de senha nas respostas', async () => {
    // Sem código válido não cadastra.
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Marina',
        telefone: '27966660001',
        senha: 'segredo1',
        codigo: '000000',
      })
      .expect(401);
    const c = await codigo('27966660001');
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Marina',
        telefone: '27966660001',
        senha: '123',
        codigo: c,
      })
      .expect(400); // senha curta
    const r = await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Marina',
        telefone: '(27) 96666-0001',
        senha: 'segredo1',
        codigo: c,
      })
      .expect(201);
    expect(r.body.usuario).toMatchObject({
      nome: 'Marina',
      telefone: '+5527966660001',
      papel: 'cliente',
      temSenha: true,
    });
    expect(JSON.stringify(r.body)).not.toMatch(
      /senhaHash|tentativasSenha|segredo1/,
    );

    const eu = await http()
      .get('/auth/eu')
      .set('Authorization', `Bearer ${r.body.token}`)
      .expect(200);
    expect(eu.body.senhaHash).toBeUndefined();

    // Cadastrar de novo o mesmo celular.
    await new Promise((ok) => setTimeout(ok, 0));
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Outra',
        telefone: '27966660001',
        senha: 'outra123',
        codigo: c,
      })
      .expect(409);

    const ok = await http()
      .post('/auth/login')
      .send({ telefone: '27966660001', senha: 'segredo1' })
      .expect(200);
    expect(ok.body.token).toBeTruthy();
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660001', senha: 'errada' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ telefone: '27900000000', senha: 'segredo1' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660001' })
      .expect(400);
  });

  it('não cadastra celular que já é de outro cliente, nem de quem pediu só pelo link', async () => {
    // Já tem conta com senha: recusa antes de mandar o SMS.
    const c = await codigo('27966660011');
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Ana Souza',
        telefone: '27966660011',
        senha: 'segredo1',
        codigo: c,
      })
      .expect(201);
    const recusado = await http()
      .post('/auth/codigo')
      .send({ telefone: '(27) 96666-0011', finalidade: 'cadastro' })
      .expect(409);
    expect(recusado.body.message).toMatch(/já está cadastrado/);

    // Cliente que pediu só com o celular (sem senha): outra pessoa não cadastra por cima.
    await http()
      .post('/auth/telefone')
      .send({ telefone: '27966660012', nome: 'Bruno Lima' })
      .expect(200);
    await http()
      .post('/auth/codigo')
      .send({ telefone: '27966660012', finalidade: 'cadastro' })
      .expect(409);
    const c2 = await codigo('27966660012');
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Outra Pessoa',
        telefone: '27966660012',
        senha: 'outra123',
        codigo: c2,
      })
      .expect(409);
    // O nome do cliente continua o mesmo.
    const volta = await http()
      .post('/auth/telefone')
      .send({ telefone: '27966660012' })
      .expect(200);
    expect(volta.body.usuario.nome).toBe('Bruno');

    // O dono do celular cria a senha em "Esqueci minha senha".
    const r = await http()
      .post('/auth/redefinir-senha')
      .send({ telefone: '27966660012', codigo: c2, senha: 'minha123' })
      .expect(200);
    expect(r.body.usuario.nome).toBe('Bruno Lima');

    // "Não é você?" no link: o cadastro de cliente novo não entra na conta de quem já tem o celular.
    const outro = await http()
      .post('/auth/telefone')
      .send({ telefone: '27966660012', nome: 'Carla Dias', novo: true })
      .expect(409);
    expect(outro.body.message).toMatch(/outro cliente/);
    const carla = await http()
      .post('/auth/telefone')
      .send({ telefone: '27966660014', nome: 'Carla Dias', novo: true })
      .expect(200);
    expect(carla.body.usuario).toMatchObject({
      nome: 'Carla Dias',
      telefone: '+5527966660014',
    });
    const comEndereco = await http()
      .patch('/auth/eu')
      .set('Authorization', `Bearer ${carla.body.token}`)
      .send({ endereco: 'Rua das Flores, 10, Centro', complemento: 'Casa 2' })
      .expect(200);
    expect(comEndereco.body).toMatchObject({
      endereco: 'Rua das Flores, 10, Centro',
      complemento: 'Casa 2',
    });

    // Celular novo continua podendo pedir o código de cadastro.
    await http()
      .post('/auth/codigo')
      .send({ telefone: '27966660013', finalidade: 'cadastro' })
      .expect(202);
  });

  it('trava depois de 5 erros e "esqueci minha senha" destrava e troca a senha', async () => {
    const c = await codigo('27966660002');
    await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Rui',
        telefone: '27966660002',
        senha: 'segredo1',
        codigo: c,
      })
      .expect(201);
    for (let i = 0; i < 5; i++) {
      await http()
        .post('/auth/login')
        .send({ telefone: '27966660002', senha: 'errada' })
        .expect(401);
    }
    // Travado, até com a senha certa.
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660002', senha: 'segredo1' })
      .expect(429);

    // O código só pode ser pedido de novo depois de 1 minuto: usa o banco para liberar.
    const { codigosLogin } = await import('../src/db/schema.js');
    const { DB } = await import('../src/db/db.js');
    await app.get(DB).delete(codigosLogin);
    const c2 = await codigo('27966660002');
    await http()
      .post('/auth/redefinir-senha')
      .send({ telefone: '27966660002', codigo: '999999', senha: 'nova1234' })
      .expect(401);
    const r = await http()
      .post('/auth/redefinir-senha')
      .send({ telefone: '27966660002', codigo: c2, senha: 'nova1234' })
      .expect(200);
    expect(r.body.token).toBeTruthy();
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660002', senha: 'segredo1' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660002', senha: 'nova1234' })
      .expect(200);
  });

  it('conta antiga, só com SMS, cria a senha pelo "esqueci minha senha"', async () => {
    const c = await codigo('27966660003');
    await http()
      .post('/auth/entrar')
      .send({ telefone: '27966660003', codigo: c, nome: 'Antigo' })
      .expect(200);
    const sem = await http()
      .post('/auth/login')
      .send({ telefone: '27966660003', senha: 'qualquer' })
      .expect(401);
    expect(sem.body.message).toContain('Esqueci minha senha');
    await http()
      .post('/auth/redefinir-senha')
      .send({ telefone: '27900000009', codigo: '123456', senha: 'nova1234' })
      .expect(404);
  });

  it('trocar senha logado: confere a atual, trava após 5 erros e conta sem senha cria a primeira', async () => {
    const c = await codigo('27966660004');
    const r = await http()
      .post('/auth/cadastrar')
      .send({
        nome: 'Lia',
        telefone: '27966660004',
        senha: 'segredo1',
        codigo: c,
      })
      .expect(201);
    const auth = `Bearer ${r.body.token}`;

    await http()
      .post('/auth/trocar-senha')
      .send({ senhaAtual: 'segredo1', novaSenha: 'nova1234' })
      .expect(401);
    await http()
      .post('/auth/trocar-senha')
      .set('Authorization', auth)
      .send({ novaSenha: 'nova1234' })
      .expect(400);
    await http()
      .post('/auth/trocar-senha')
      .set('Authorization', auth)
      .send({ senhaAtual: 'segredo1', novaSenha: '123' })
      .expect(400);
    const errada = await http()
      .post('/auth/trocar-senha')
      .set('Authorization', auth)
      .send({ senhaAtual: 'errada', novaSenha: 'nova1234' })
      .expect(401);
    expect(errada.body.message).toBe('A senha atual está errada.');
    const ok = await http()
      .post('/auth/trocar-senha')
      .set('Authorization', auth)
      .send({ senhaAtual: 'segredo1', novaSenha: 'nova1234' })
      .expect(200);
    expect(ok.body.temSenha).toBe(true);
    expect(JSON.stringify(ok.body)).not.toMatch(/senhaHash|nova1234/);
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660004', senha: 'segredo1' })
      .expect(401);
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660004', senha: 'nova1234' })
      .expect(200);

    for (let i = 0; i < 5; i++) {
      await http()
        .post('/auth/trocar-senha')
        .set('Authorization', auth)
        .send({ senhaAtual: 'errada', novaSenha: 'outra123' })
        .expect(401);
    }
    await http()
      .post('/auth/trocar-senha')
      .set('Authorization', auth)
      .send({ senhaAtual: 'nova1234', novaSenha: 'outra123' })
      .expect(429);

    // Conta antiga, só com SMS: cria a primeira senha sem informar a atual.
    const c2 = await codigo('27966660005');
    const antigo = await http()
      .post('/auth/entrar')
      .send({ telefone: '27966660005', codigo: c2, nome: 'Antigo' })
      .expect(200);
    await http()
      .post('/auth/trocar-senha')
      .set('Authorization', `Bearer ${antigo.body.token}`)
      .send({ novaSenha: 'primeira1' })
      .expect(200);
    await http()
      .post('/auth/login')
      .send({ telefone: '27966660005', senha: 'primeira1' })
      .expect(200);
  });
});
