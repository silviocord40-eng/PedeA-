import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import { type MensagemPush, EnviadorPush } from '../src/notificacoes/enviador-push.js';
import { type Estorno, GatewayPagamento, GatewaySimulado } from '../src/pagamentos/gateway.js';

class PushEspiao extends EnviadorPush {
  enviados: { tokens: string[]; mensagem: MensagemPush }[] = [];
  async enviar(tokens: string[], mensagem: MensagemPush) {
    this.enviados.push({ tokens, mensagem });
  }
  para(token: string) {
    return this.enviados.filter((e) => e.tokens.includes(token)).map((e) => e.mensagem);
  }
}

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

describe('aviso de pedido pronto para o garçom e o entregador', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  let gateway: GatewayEspiao;
  let push: PushEspiao;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    gateway = new GatewayEspiao();
    push = new PushEspiao();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .overrideProvider(GatewayPagamento)
      .useValue(gateway)
      .overrideProvider(EnviadorPush)
      .useValue(push)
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

  /** Loja aprovada, aberta, com taxa de entrega de R$ 6 e cardápio com Moqueca (com adicionais) e Água. */
  async function montarLoja() {
    const dono = await entrar('27998887766', 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({
        nome: 'Moqueca da Praia',
        cnpj: '11.222.333/0001-81',
        telefone: '27998887766',
        endereco: 'Praia da Costa',
      })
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
      .send({ aberto: true, taxaEntregaCentavos: 600, distribuirMesas: true })
      .expect(200);

    const moqueca = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', precoCentavos: 8990 })
      .expect(201);
    const grupo = await http()
      .post(`/restaurantes/meu/itens/${moqueca.body.id}/grupos`)
      .set('Authorization', dono)
      .send({
        nome: 'Acompanhamento',
        minimo: 1,
        maximo: 1,
        opcoes: [{ nome: 'Arroz' }, { nome: 'Pirão', precoCentavos: 500 }],
      })
      .expect(201);
    const agua = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Água', precoCentavos: 400 })
      .expect(201);
    const pirao = grupo.body.adicionais.find((a: { nome: string }) => a.nome === 'Pirão').id as string;
    return {
      dono,
      lojaId: loja.body.id as string,
      moquecaId: moqueca.body.id as string,
      aguaId: agua.body.id as string,
      pirao,
    };
  }

  const esperar = () => new Promise((r) => setTimeout(r, 100));

  async function profissional(dono: string, dados: Record<string, unknown>, token: string) {
    const criado = await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ ...dados, senha: 'segredo1' })
      .expect(201);
    const login = await http().post('/auth/login').send({ telefone: dados.telefone, senha: 'segredo1' }).expect(200);
    const auth = `Bearer ${login.body.token}`;
    await http().post('/dispositivos').set('Authorization', auth).send({ token, plataforma: 'android' }).expect(204);
    return { id: criado.body.id as string, auth };
  }

  /** Só os avisos de pronto (o entregador também recebe o de pedido novo, como a equipe de pedidos). */
  const prontos = (quem: string) => push.para(`ExponentPushToken[${quem}]`).filter((m) => m.titulo.includes('pronto'));

  const status = (dono: string, id: string, s: string, extra: Record<string, string> = {}) =>
    http()
      .post(`/restaurantes/meu/pedidos/${id}/status`)
      .set('Authorization', dono)
      .send({ status: s, ...extra });

  it('avisa o garçom responsável quando o pedido da mesa fica pronto', async () => {
    const loja = await montarLoja();
    const ana = await profissional(
      loja.dono,
      { nome: 'Ana', cargo: 'garcom', telefone: '27911110071' },
      'ExponentPushToken[ana]',
    );
    const bia = await profissional(
      loja.dono,
      { nome: 'Bia', cargo: 'garcom', telefone: '27911110072' },
      'ExponentPushToken[bia]',
    );

    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '5' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', loja.dono)
      .send({ garcomId: ana.id })
      .expect(200);
    const pedido = await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ nome: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    const id = pedido.body.id as string;
    for (const s of ['em_preparo']) await status(loja.dono, id, s).expect(200);
    await esperar();
    const antes = push.para('ExponentPushToken[ana]').length;
    expect(push.para('ExponentPushToken[ana]').some((m) => m.titulo.includes('pronto'))).toBe(false);

    await status(loja.dono, id, 'pronto').expect(200);
    await esperar();
    expect(push.para('ExponentPushToken[ana]')).toHaveLength(antes + 1);
    expect(push.para('ExponentPushToken[ana]').at(-1)).toMatchObject({
      titulo: 'Pedido da mesa 5 pronto',
      corpo: expect.stringContaining('de Rita está pronto na cozinha. Pode levar para a mesa 5.'),
      dados: { tela: 'restaurante/pedidos', pedidoId: id },
    });
    // Só o garçom responsável: a outra garçonete não recebe o aviso de pronto.
    expect(push.para('ExponentPushToken[bia]').some((m) => m.titulo.includes('pronto'))).toBe(false);
  });

  it('avisa o garçom responsável pela mesa quando sai um pedido nela, e só ele entre os garçons', async () => {
    const loja = await montarLoja();
    await http()
      .post('/dispositivos')
      .set('Authorization', loja.dono)
      .send({ token: 'ExponentPushToken[dono]', plataforma: 'android' })
      .expect(204);
    const ana = await profissional(
      loja.dono,
      { nome: 'Ana', cargo: 'garcom', telefone: '27911110081' },
      'ExponentPushToken[ana]',
    );
    const bia = await profissional(
      loja.dono,
      { nome: 'Bia', cargo: 'garcom', telefone: '27911110082' },
      'ExponentPushToken[bia]',
    );
    await profissional(
      loja.dono,
      { nome: 'Caio', cargo: 'cozinheiro', telefone: '27911110083' },
      'ExponentPushToken[caio]',
    );

    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '5' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', loja.dono)
      .send({ garcomId: ana.id })
      .expect(200);

    // A garçonete sabe quem ela é na equipe, para a tela Mesas destacar as mesas dela.
    const eu = await http().get('/restaurantes/meu').set('Authorization', ana.auth).expect(200);
    expect(eu.body.acesso.funcionarioId).toBe(ana.id);

    const pedido = await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ nome: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 2 }] })
      .expect(201);
    await esperar();

    expect(push.para('ExponentPushToken[ana]')).toEqual([
      {
        titulo: 'Pedido novo na sua mesa 5',
        corpo: 'Rita: 2× Água. Total: R$ 8,00.',
        dados: { tela: 'restaurante/mesas', mesaId: mesa.body.id, pedidoId: pedido.body.id },
      },
    ]);
    // Outra garçonete não é avisada da mesa que não é dela; o dono e a cozinha recebem o aviso de pedido novo.
    expect(push.para('ExponentPushToken[bia]')).toHaveLength(0);
    for (const quem of ['dono', 'caio'])
      expect(push.para(`ExponentPushToken[${quem}]`)).toEqual([
        expect.objectContaining({ titulo: 'Pedido novo na mesa 5' }),
      ]);

    // O pedido já aparece na mesa, na tela Mesas da garçonete.
    const mesas = await http().get('/restaurantes/meu/mesas').set('Authorization', ana.auth).expect(200);
    const daAna = mesas.body.find((m: { id: string }) => m.id === mesa.body.id);
    expect(daAna.garcomId).toBe(ana.id);
    expect(daAna.conta.pedidos.map((p: { id: string }) => p.id)).toEqual([pedido.body.id]);

    // Quando a própria garçonete lança o pedido pelo painel, ela não é avisada do que acabou de lançar.
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.body.id}/pedidos`)
      .set('Authorization', ana.auth)
      .send({ itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    await esperar();
    expect(push.para('ExponentPushToken[ana]')).toHaveLength(1);
    expect(push.para('ExponentPushToken[caio]').at(-1)).toMatchObject({
      titulo: 'Pedido novo na mesa 5',
      corpo: expect.stringContaining('Lançado pela equipe.'),
    });
    expect(push.para('ExponentPushToken[bia]')).toHaveLength(0);
  });

  it('avisa o entregador escolhido quando o delivery fica pronto, e ele mesmo sai para entregar', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const joao = await profissional(
      loja.dono,
      { nome: 'João', cargo: 'entregador', telefone: '27988881111' },
      'ExponentPushToken[joao]',
    );
    const lia = await profissional(
      loja.dono,
      { nome: 'Lia', cargo: 'entregador', telefone: '27988882222' },
      'ExponentPushToken[lia]',
    );
    const entregadores = (await http().get('/restaurantes/meu/entregadores').set('Authorization', loja.dono)).body as {
      id: string;
      nome: string;
    }[];
    const idDe = (nome: string) => entregadores.find((e) => e.nome === nome)!.id;

    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua Sete, 10',
        formaPagamento: 'dinheiro',
        itens: [{ itemId: loja.aguaId, quantidade: 1 }],
      })
      .expect(201);
    const id = criado.body.id as string;
    const escolher = (entregadorId: string | null) =>
      http().post(`/restaurantes/meu/pedidos/${id}/entregador`).set('Authorization', loja.dono).send({ entregadorId });

    // Escolhido assim que o pedido chega (já na fila da cozinha): João já vê a entrega.
    await escolher(idDe('João')).expect(200);
    const recebido = await http().get('/entregador/entregas').set('Authorization', joao.auth).expect(200);
    expect(recebido.body.map((p: { id: string; status: string }) => [p.id, p.status])).toEqual([[id, 'aceito']]);

    await escolher(idDe('Lia')).expect(200);
    const trocado = await escolher(idDe('João')).expect(200);
    expect(trocado.body.entregador.nome).toBe('João');
    await escolher('00000000-0000-0000-0000-000000000000').expect(404);
    await esperar();
    // Escolher com o pedido ainda na cozinha não avisa ninguém.
    expect(prontos('joao')).toHaveLength(0);

    // A tela do entregador já mostra o pedido que ele vai buscar.
    const naFila = await http().get('/entregador/entregas').set('Authorization', joao.auth).expect(200);
    expect(naFila.body.map((p: { id: string; status: string }) => [p.id, p.status])).toEqual([[id, 'aceito']]);
    // Ainda não está pronto: não dá para sair.
    await http().post(`/entregador/entregas/${id}/saiu`).set('Authorization', joao.auth).expect(409);

    await status(loja.dono, id, 'em_preparo').expect(200);
    await status(loja.dono, id, 'pronto').expect(200);
    await esperar();
    expect(prontos('joao')).toEqual([
      {
        titulo: expect.stringMatching(/^Pedido #\w{4} pronto para buscar$/),
        corpo: 'Retire no restaurante e leve para Rua Sete, 10, Vila Velha - ES.',
        dados: { tela: 'entregador', pedidoId: id },
      },
    ]);
    expect(prontos('lia')).toHaveLength(0);

    // Outro entregador não sai com o pedido de João.
    await http().post(`/entregador/entregas/${id}/saiu`).set('Authorization', lia.auth).expect(404);
    const saiu = await http().post(`/entregador/entregas/${id}/saiu`).set('Authorization', joao.auth).expect(200);
    expect(saiu.body.status).toBe('em_rota');
    await esperar();
    // Quem saiu foi ele mesmo: não recebe "Nova entrega".
    expect(push.para('ExponentPushToken[joao]').some((m) => m.titulo.includes('Nova entrega'))).toBe(false);
    await escolher(idDe('Lia')).expect(409);
  });

  it('com o pedido já pronto, avisa o entregador assim que é escolhido, e só ele marca que saiu', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    await profissional(
      loja.dono,
      { nome: 'João', cargo: 'entregador', telefone: '27988881111' },
      'ExponentPushToken[joao]',
    );
    const [joao] = (await http().get('/restaurantes/meu/entregadores').set('Authorization', loja.dono)).body;

    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco: 'Rua Sete, 10',
        formaPagamento: 'dinheiro',
        itens: [{ itemId: loja.aguaId, quantidade: 1 }],
      })
      .expect(201);
    const id = criado.body.id as string;
    for (const s of ['em_preparo', 'pronto']) await status(loja.dono, id, s).expect(200);
    await esperar();
    expect(prontos('joao')).toHaveLength(0);

    await http()
      .post(`/restaurantes/meu/pedidos/${id}/entregador`)
      .set('Authorization', loja.dono)
      .send({ entregadorId: joao.id })
      .expect(200);
    await esperar();
    expect(push.para('ExponentPushToken[joao]').at(-1)?.titulo).toContain('pronto para buscar');

    // O restaurante não marca "saiu para entrega": isso é só do entregador.
    const negado = await status(loja.dono, id, 'em_rota').expect(403);
    expect(negado.body.message).toContain('Só o entregador');

    // Pedido de mesa não tem entregador.
    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '1' })
      .expect(201);
    const daMesa = await http()
      .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
      .send({ itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    await http()
      .post(`/restaurantes/meu/pedidos/${daMesa.body.id}/entregador`)
      .set('Authorization', loja.dono)
      .send({ entregadorId: joao.id })
      .expect(400);
  });

  it('o cliente pede a conta pelo QR Code e o garçom da mesa e o caixa são avisados na hora', async () => {
    const loja = await montarLoja();
    await http()
      .post('/dispositivos')
      .set('Authorization', loja.dono)
      .send({ token: 'ExponentPushToken[dono]', plataforma: 'android' })
      .expect(204);
    const ana = await profissional(
      loja.dono,
      { nome: 'Ana', cargo: 'garcom', telefone: '27911110081' },
      'ExponentPushToken[ana]',
    );
    await profissional(loja.dono, { nome: 'Bia', cargo: 'garcom', telefone: '27911110082' }, 'ExponentPushToken[bia]');
    await profissional(loja.dono, { nome: 'Caio', cargo: 'caixa', telefone: '27911110083' }, 'ExponentPushToken[caio]');

    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '7' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', loja.dono)
      .send({ garcomId: ana.id })
      .expect(200);
    const codigo = mesa.body.link.split('/').at(-1);
    await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ nome: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 2 }] })
      .expect(201);

    await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'debito' }).expect(200);
    await esperar();
    const conta = (quem: string) =>
      push.para(`ExponentPushToken[${quem}]`).filter((m) => m.titulo.startsWith('Mesa 7 pediu'));

    // A garçonete da mesa recebe uma vez, com o total e como o cliente vai pagar.
    expect(conta('ana')).toEqual([
      {
        titulo: 'Mesa 7 pediu a conta',
        corpo: 'Total: R$ 8,00 · vai pagar com débito. Leve a maquininha ou chame o caixa.',
        dados: { tela: 'restaurante/mesas' },
      },
    ]);
    // O caixa e o dono também.
    for (const quem of ['caio', 'dono'])
      expect(conta(quem)).toEqual([
        {
          titulo: 'Mesa 7 pediu para fechar a comanda',
          corpo: 'Total: R$ 8,00 · vai pagar com débito',
          dados: { tela: 'restaurante/caixa' },
        },
      ]);
    // Garçom de outra mesa não é avisado.
    expect(conta('bia')).toEqual([]);
  });
  it('sem mesas distribuídas, todos os garçons são avisados de todas as mesas', async () => {
    const loja = await montarLoja();
    await http().patch('/restaurantes/meu').set('Authorization', loja.dono).send({ distribuirMesas: false }).expect(200);
    const ana = await profissional(
      loja.dono,
      { nome: 'Ana', cargo: 'garcom', telefone: '27911110091' },
      'ExponentPushToken[ana]',
    );
    await profissional(loja.dono, { nome: 'Bia', cargo: 'garcom', telefone: '27911110092' }, 'ExponentPushToken[bia]');

    // Só o dono escolhe se distribui as mesas e qual mesa é de qual garçom.
    await http().patch('/restaurantes/meu').set('Authorization', ana.auth).send({ distribuirMesas: true }).expect(403);
    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '9' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', ana.auth)
      .send({ garcomId: ana.id })
      .expect(403);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', loja.dono)
      .send({ garcomId: ana.id })
      .expect(409);

    const codigo = mesa.body.link.split('/').at(-1);
    const pedido = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ nome: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
      .expect(201);
    expect(pedido.body.garcom).toBeNull();
    const id = pedido.body.id as string;
    for (const s of ['em_preparo', 'pronto']) await status(loja.dono, id, s).expect(200);
    await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'pix' }).expect(200);
    await esperar();

    for (const quem of ['ana', 'bia'])
      expect(push.para(`ExponentPushToken[${quem}]`).map((m) => m.titulo)).toEqual([
        'Pedido novo na mesa 9',
        'Pedido da mesa 9 pronto',
        'Mesa 9 pediu a conta',
      ]);
  });

  it('garçom com o horário bloqueado: a mesa dele avisa os outros garçons', async () => {
    const loja = await montarLoja();
    const [ana] = [
      await profissional(loja.dono, { nome: 'Ana', cargo: 'garcom', telefone: '27911110071' }, 'ExponentPushToken[ana]'),
      await profissional(loja.dono, { nome: 'Bia', cargo: 'garcom', telefone: '27911110072' }, 'ExponentPushToken[bia]'),
    ];
    const mesa = await http()
      .post('/restaurantes/meu/mesas')
      .set('Authorization', loja.dono)
      .send({ numero: '5' })
      .expect(201);
    await http()
      .patch(`/restaurantes/meu/mesas/${mesa.body.id}`)
      .set('Authorization', loja.dono)
      .send({ garcomId: ana.id })
      .expect(200);
    const pedir = async () =>
      (
        await http()
          .post(`/mesas/${mesa.body.link.split('/').at(-1)}/pedidos`)
          .send({ nome: 'Rita', itens: [{ itemId: loja.aguaId, quantidade: 1 }] })
          .expect(201)
      ).body.id as string;

    // O bloqueio começa com um pedido da Ana já na cozinha.
    const antes = await pedir();
    await http()
      .post(`/restaurantes/meu/funcionarios/${ana.id}/bloqueios`)
      .set('Authorization', loja.dono)
      .send({ dias: [0, 1, 2, 3, 4, 5, 6], de: '00:00', ate: '00:00' })
      .expect(201);
    await esperar();
    push.enviados = [];

    await status(loja.dono, antes, 'em_preparo').expect(200);
    await status(loja.dono, antes, 'pronto').expect(200);
    await pedir();
    await esperar();
    expect(push.para('ExponentPushToken[ana]')).toEqual([]);
    expect(push.para('ExponentPushToken[bia]').map((m) => m.titulo)).toEqual([
      'Pedido da mesa 5 pronto',
      'Pedido novo na mesa 5',
    ]);
  });
});
