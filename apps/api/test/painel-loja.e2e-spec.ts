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

describe('painel: dados da loja, horários, cardápio e profissionais', () => {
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

  async function loja(celular: string, nome: string, cnpj: string) {
    const dono = await entrar(celular, 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome, cnpj, telefone: celular, endereco: 'Rua A, 1' })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http()
      .post(`/admin/restaurantes/${r.body.id}/aprovar`)
      .set('Authorization', admin)
      .expect(200);
    return { dono, id: r.body.id as string, slug: r.body.slug as string };
  }

  it('a loja salva nome, endereço, descrição e horários, e o cliente vê no link', async () => {
    const { dono, slug } = await loja(
      '27955550011',
      'Sabor da Ilha',
      '11.222.333/0001-81',
    );
    const horarios = [
      { dia: 5, abre: '18:00', fecha: '02:00' },
      { dia: 1, abre: '18:00', fecha: '23:00' },
      { dia: 1, abre: '11:00', fecha: '15:00' },
    ];
    const r = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({
        nome: 'Sabor da Ilha Bistrô',
        endereco: 'Rua B, 2',
        descricao: 'Frutos do mar.',
        horarios,
      })
      .expect(200);
    expect(r.body.nome).toBe('Sabor da Ilha Bistrô');
    expect(r.body.enderecoTexto).toBe('Rua B, 2');
    expect(
      r.body.horarios.map(
        (h: { dia: number; abre: string }) => `${h.dia} ${h.abre}`,
      ),
    ).toEqual(['1 11:00', '1 18:00', '5 18:00']);
    const publico = await http().get(`/lojas/link/${slug}`).expect(200);
    expect(publico.body.restaurante.descricao).toBe('Frutos do mar.');
    expect(publico.body.restaurante.horarios).toHaveLength(3);

    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ horarios: [{ dia: 2, abre: '25:00', fecha: '23:00' }] })
      .expect(400);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ horarios: [{ dia: 7, abre: '10:00', fecha: '23:00' }] })
      .expect(400);
  });

  it('a loja salva o WhatsApp e o cliente vê no link', async () => {
    const { dono, slug } = await loja(
      '27955550012',
      'Zap Burguer',
      '11.222.333/0001-81',
    );
    const sem = await http().get(`/lojas/link/${slug}`).expect(200);
    expect(sem.body.restaurante.whatsapp).toBeNull();
    // Sem WhatsApp, o "Falar com o restaurante" usa o celular do cadastro da loja.
    expect(sem.body.restaurante.contatoWhatsapp).toMatch(/^\+55\d{10,11}$/);
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ whatsapp: '123' })
      .expect(400);
    const r = await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ whatsapp: '(27) 99888-7766' })
      .expect(200);
    expect(r.body.whatsapp).toBe('+5527998887766');
    const publico = await http().get(`/lojas/link/${slug}`).expect(200);
    expect(publico.body.restaurante.whatsapp).toBe('+5527998887766');
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ whatsapp: '' })
      .expect(200);
    const apagado = await http().get(`/lojas/link/${slug}`).expect(200);
    expect(apagado.body.restaurante.whatsapp).toBeNull();
  });

  it('o produto tem tempo de preparo e o profissional tem endereço e descrição da função', async () => {
    const { dono, slug } = await loja(
      '27955550012',
      'Casa do Peixe',
      '11.444.777/0001-61',
    );
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({
        nome: 'Moqueca',
        descricao: 'Peixe, tomate e coentro',
        precoCentavos: 8990,
        tempoPreparoMin: 30,
      })
      .expect(201);
    expect(item.body.tempoPreparoMin).toBe(30);
    const publico = await http().get(`/lojas/link/${slug}`).expect(200);
    expect(publico.body.semCategoria[0].tempoPreparoMin).toBe(30);

    const f = await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({
        nome: 'Ana',
        cargo: 'garcom',
        telefone: '27999991111',
        senha: 'segredo1',
        endereco: 'Rua C, 3',
        funcaoDescricao: 'Atende o salão.',
      })
      .expect(201);
    expect(f.body.endereco).toBe('Rua C, 3');
    expect(f.body.funcaoDescricao).toBe('Atende o salão.');
  });
});
