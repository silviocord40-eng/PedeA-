import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';

/** Guarda as mensagens em vez de mandar SMS, para o teste ler o código. */
class SmsDeTeste extends EnviadorSms {
  mensagens: { telefone: string; mensagem: string }[] = [];
  async enviar(telefone: string, mensagem: string) {
    this.mensagens.push({ telefone, mensagem });
  }
  ultimoCodigo(telefone: string): string {
    const msg = this.mensagens.filter((m) => m.telefone === telefone).at(-1);
    return msg?.mensagem.match(/\d{6}/)?.[0] ?? '';
  }
}

const CNPJ_VALIDO = '11.222.333/0001-81';

describe('login por telefone e cadastro do restaurante', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;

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

  async function entrar(telefone: string, nome: string): Promise<string> {
    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone }).expect(202);
    const normalizado = `+55${telefone.replace(/\D/g, '')}`;
    const res = await request(app.getHttpServer())
      .post('/auth/entrar')
      .send({ telefone, codigo: sms.ultimoCodigo(normalizado), nome })
      .expect(200);
    return res.body.token as string;
  }

  it('cria a conta no primeiro acesso e devolve um token', async () => {
    const token = await entrar('(27) 99888-7766', 'Ana');
    const eu = await request(app.getHttpServer()).get('/auth/eu').set('Authorization', `Bearer ${token}`).expect(200);
    expect(eu.body).toMatchObject({ nome: 'Ana', telefone: '+5527998887766', papel: 'cliente' });
  });

  it('recusa celular inválido e código errado', async () => {
    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '3322-1100' }).expect(400);

    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27998887766' }).expect(202);
    const res = await request(app.getHttpServer())
      .post('/auth/entrar')
      .send({ telefone: '27998887766', codigo: '000000', nome: 'Ana' });
    // A chance de o código sorteado ser 000000 é de 1 em 1 milhão.
    expect(res.status).toBe(401);
  });

  it('não reenvia código antes de um minuto', async () => {
    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27998887766' }).expect(202);
    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27998887766' }).expect(429);
  });

  it('não deixa usar o mesmo código duas vezes', async () => {
    await request(app.getHttpServer()).post('/auth/codigo').send({ telefone: '27998887766' }).expect(202);
    const codigo = sms.ultimoCodigo('+5527998887766');
    const corpo = { telefone: '27998887766', codigo, nome: 'Ana' };
    await request(app.getHttpServer()).post('/auth/entrar').send(corpo).expect(200);
    await request(app.getHttpServer()).post('/auth/entrar').send(corpo).expect(401);
  });

  it('exige login para cadastrar restaurante', async () => {
    await request(app.getHttpServer()).post('/restaurantes').send({}).expect(401);
  });

  it('cadastra o restaurante, o admin aprova e começa o teste grátis de 30 dias', async () => {
    const dono = await entrar('27998887766', 'Bruno');
    const http = () => request(app.getHttpServer());

    await http()
      .post('/restaurantes')
      .set('Authorization', `Bearer ${dono}`)
      .send({ nome: 'Moqueca da Praia', cnpj: '11.222.333/0001-82', telefone: '27998887766', endereco: 'Praia da Costa' })
      .expect(400);

    const criado = await http()
      .post('/restaurantes')
      .set('Authorization', `Bearer ${dono}`)
      .send({ nome: 'Moqueca da Praia', cnpj: CNPJ_VALIDO, telefone: '27998887766', endereco: 'Praia da Costa' })
      .expect(201);
    expect(criado.body).toMatchObject({ situacao: 'pendente', cidade: 'Vila Velha', cnpj: '11222333000181' });

    const pendente = await http().get('/restaurantes/meu').set('Authorization', `Bearer ${dono}`).expect(200);
    expect(pendente.body.assinatura).toMatchObject({ status: 'aguardando_aprovacao' });

    // Dono não acessa a área do admin.
    await http().get('/admin/restaurantes').set('Authorization', `Bearer ${dono}`).expect(403);

    const admin = await entrar('27999990000', 'Admin PedeAí');
    const lista = await http()
      .get('/admin/restaurantes?situacao=pendente')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(lista.body).toHaveLength(1);

    await http()
      .post(`/admin/restaurantes/${criado.body.id}/aprovar`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);

    const aprovado = await http().get('/restaurantes/meu').set('Authorization', `Bearer ${dono}`).expect(200);
    expect(aprovado.body.situacao).toBe('aprovado');
    expect(aprovado.body.assinatura).toMatchObject({ status: 'teste', diasRestantesDeTeste: 30 });
    expect(aprovado.body.assinatura.precoMensal.replace(/\s/g, ' ')).toBe('R$ 89,00');
  });

  it('não aceita dois restaurantes com o mesmo CNPJ', async () => {
    const dados = { nome: 'Loja', cnpj: CNPJ_VALIDO, telefone: '27998887766', endereco: 'Centro' };
    const a = await entrar('27998887766', 'Carla');
    const b = await entrar('27997776655', 'Davi');
    await request(app.getHttpServer()).post('/restaurantes').set('Authorization', `Bearer ${a}`).send(dados).expect(201);
    await request(app.getHttpServer()).post('/restaurantes').set('Authorization', `Bearer ${b}`).send(dados).expect(409);
  });
});
