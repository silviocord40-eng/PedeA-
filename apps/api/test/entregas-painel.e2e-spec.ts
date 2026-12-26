import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import {
  type MensagemPush,
  EnviadorPush,
} from '../src/notificacoes/enviador-push.js';
import {
  type Estorno,
  GatewayPagamento,
  GatewaySimulado,
} from '../src/pagamentos/gateway.js';

class PushEspiao extends EnviadorPush {
  enviados: { tokens: string[]; mensagem: MensagemPush }[] = [];
  async enviar(tokens: string[], mensagem: MensagemPush) {
    this.enviados.push({ tokens, mensagem });
  }
  para(token: string) {
    return this.enviados
      .filter((e) => e.tokens.includes(token))
      .map((e) => e.mensagem);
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

describe('entregas no painel principal', () => {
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
    await http()
      .post(`/admin/restaurantes/${loja.body.id}/aprovar`)
      .set('Authorization', admin)
      .expect(200);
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
    const pirao = grupo.body.adicionais.find(
      (a: { nome: string }) => a.nome === 'Pirão',
    ).id as string;
    return {
      dono,
      lojaId: loja.body.id as string,
      moquecaId: moqueca.body.id as string,
      aguaId: agua.body.id as string,
      pirao,
    };
  }

  async function entregador(dono: string, nome: string, telefone: string) {
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({
        nome,
        cargo: 'entregador',
        telefone,
        senha: 'segredo1',
        marcaMoto: 'Honda',
        modeloMoto: 'CG 160',
      })
      .expect(201);
    const r = await http()
      .post('/auth/login')
      .send({ telefone, senha: 'segredo1' })
      .expect(200);
    return `Bearer ${r.body.token}`;
  }

  async function pedidoPronto(
    loja: Awaited<ReturnType<typeof montarLoja>>,
    cliente: string,
    endereco: string,
  ) {
    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: loja.lojaId,
        endereco,
        formaPagamento: 'pix',
        itens: [{ itemId: loja.aguaId, quantidade: 1 }],
      })
      .expect(201);
    await http()
      .post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`)
      .expect(200);
    for (const status of ['em_preparo', 'pronto']) {
      await http()
        .post(`/restaurantes/meu/pedidos/${criado.body.id}/status`)
        .set('Authorization', loja.dono)
        .send({ status })
        .expect(200);
    }
    return criado.body.id as string;
  }

  it('o dono vê todas as entregas e cada entregador só as dele', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const joao = await entregador(loja.dono, 'João', '27988881111');
    const maria = await entregador(loja.dono, 'Maria', '27988882222');
    const equipe = (
      await http()
        .get('/restaurantes/meu/entregadores')
        .set('Authorization', loja.dono)
        .expect(200)
    ).body as {
      id: string;
      nome: string;
    }[];
    const idJoao = equipe.find((e) => e.nome === 'João')!.id;
    const idMaria = equipe.find((e) => e.nome === 'Maria')!.id;

    const p1 = await pedidoPronto(loja, cliente, 'Rua Um, 1');
    const p2 = await pedidoPronto(loja, cliente, 'Rua Dois, 2');
    const p3 = await pedidoPronto(loja, cliente, 'Rua Três, 3');
    for (const [id, entregadorId, quem] of [
      [p1, idJoao, joao],
      [p2, idMaria, maria],
    ]) {
      await http()
        .post(`/restaurantes/meu/pedidos/${id}/entregador`)
        .set('Authorization', loja.dono)
        .send({ entregadorId })
        .expect(200);
      await http()
        .post(`/entregador/entregas/${id}/saiu`)
        .set('Authorization', quem)
        .expect(200);
    }
    const codigo = (
      await http().get(`/pedidos/${p1}`).set('Authorization', cliente)
    ).body.codigoEntrega;
    await http()
      .post(`/entregador/entregas/${p1}/entregue`)
      .set('Authorization', joao)
      .send({ codigoEntrega: codigo })
      .expect(200);

    // O dono vê as três, com o resumo do dia e de cada entregador.
    const painel = await http()
      .get('/restaurantes/meu/entregas')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(
      painel.body.entregas.map((e: { id: string }) => e.id).sort(),
    ).toEqual([p1, p2, p3].sort());
    expect(painel.body.resumo).toMatchObject({
      aguardando: 1,
      emRota: 1,
      entregues: 1,
      taxasCentavos: 600,
    });
    expect(painel.body.entregadores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: idJoao,
          nome: 'João',
          emRota: 0,
          entregues: 1,
          taxasCentavos: 600,
        }),
        expect.objectContaining({
          id: idMaria,
          nome: 'Maria',
          emRota: 1,
          entregues: 0,
        }),
      ]),
    );
    expect(
      painel.body.entregas.find((e: { id: string }) => e.id === p2).entregador
        .nome,
    ).toBe('Maria');
    expect(painel.body.entregas[0].codigoEntrega).toBeUndefined();

    // Cada entregador só vê as dele, e não acessa a tela do dono.
    const deJoao = await http()
      .get('/entregador/entregas')
      .set('Authorization', joao)
      .expect(200);
    expect(deJoao.body.map((e: { id: string }) => e.id)).toEqual([p1]);
    const deMaria = await http()
      .get('/entregador/entregas')
      .set('Authorization', maria)
      .expect(200);
    expect(deMaria.body.map((e: { id: string }) => e.id)).toEqual([p2]);
    await http()
      .get('/restaurantes/meu/entregas')
      .set('Authorization', joao)
      .expect(403);
    await http()
      .post(`/entregador/entregas/${p2}/entregue`)
      .set('Authorization', joao)
      .send({ codigoEntrega: '0000' })
      .expect(404);

    // Se acontecer algo com a Maria, quem está no acompanhamento de pedidos confirma com o código do cliente.
    const codigo2 = (
      await http().get(`/pedidos/${p2}`).set('Authorization', cliente)
    ).body.codigoEntrega as string;
    await http()
      .post(`/restaurantes/meu/pedidos/${p2}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'entregue', codigoEntrega: codigo2 === '0000' ? '1111' : '0000' })
      .expect(400);
    const confirmado = await http()
      .post(`/restaurantes/meu/pedidos/${p2}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'entregue', codigoEntrega: codigo2 })
      .expect(200);
    expect(confirmado.body.status).toBe('entregue');

    // Outro dia: nada; dia inválido: erro.
    const ontem = await http()
      .get('/restaurantes/meu/entregas?dia=2020-01-01')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(ontem.body.entregas).toEqual([]);
    await http()
      .get('/restaurantes/meu/entregas?dia=ontem')
      .set('Authorization', loja.dono)
      .expect(400);
  });
  it('mostra o valor de cada entrega do entregador e o total a receber no período', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');
    const joao = await entregador(loja.dono, 'João', '27988881111');
    const equipe = (
      await http()
        .get('/restaurantes/meu/funcionarios')
        .set('Authorization', loja.dono)
        .expect(200)
    ).body as { nome: string; entregadorId: string | null }[];
    const idJoao = equipe.find((f) => f.nome === 'João')!.entregadorId!;
    expect(idJoao).toBeTruthy();

    const ids: string[] = [];
    for (const endereco of ['Rua Um, 1', 'Rua Dois, 2', 'Rua Três, 3']) {
      const id = await pedidoPronto(loja, cliente, endereco);
      await http()
        .post(`/restaurantes/meu/pedidos/${id}/entregador`)
        .set('Authorization', loja.dono)
        .send({ entregadorId: idJoao })
        .expect(200);
      await http()
        .post(`/entregador/entregas/${id}/saiu`)
        .set('Authorization', joao)
        .expect(200);
      ids.push(id);
    }
    // Duas entregues; a terceira ainda está em rota e não conta.
    for (const id of ids.slice(0, 2)) {
      const codigo = (
        await http().get(`/pedidos/${id}`).set('Authorization', cliente)
      ).body.codigoEntrega;
      await http()
        .post(`/entregador/entregas/${id}/entregue`)
        .set('Authorization', joao)
        .send({ codigoEntrega: codigo })
        .expect(200);
    }

    const extrato = await http()
      .get(`/restaurantes/meu/entregadores/${idJoao}/extrato`)
      .set('Authorization', loja.dono)
      .expect(200);
    expect(extrato.body).toMatchObject({
      entregador: { id: idJoao, nome: 'João' },
      quantidade: 2,
      totalCentavos: 1200,
    });
    expect(
      extrato.body.entregas.map((e: { id: string }) => e.id).sort(),
    ).toEqual(ids.slice(0, 2).sort());
    expect(extrato.body.entregas[0]).toMatchObject({
      taxaEntregaCentavos: 600,
    });

    // Período no passado: nada a receber.
    const antigo = await http()
      .get(
        `/restaurantes/meu/entregadores/${idJoao}/extrato?de=2020-01-01&ate=2020-01-31`,
      )
      .set('Authorization', loja.dono)
      .expect(200);
    expect(antigo.body).toMatchObject({ quantidade: 0, totalCentavos: 0 });

    await http()
      .get(
        `/restaurantes/meu/entregadores/${idJoao}/extrato?de=2020-02-01&ate=2020-01-01`,
      )
      .set('Authorization', loja.dono)
      .expect(400);
    // O próprio entregador vê o mesmo total, com o quanto cada restaurante deve.
    const meu = await http()
      .get('/entregador/extrato')
      .set('Authorization', joao)
      .expect(200);
    expect(meu.body).toMatchObject({
      quantidade: 2,
      totalCentavos: 1200,
      restaurantes: [
        {
          id: loja.lojaId,
          nome: 'Moqueca da Praia',
          quantidade: 2,
          totalCentavos: 1200,
        },
      ],
    });
    expect(meu.body.entregas[0]).toMatchObject({
      taxaEntregaCentavos: 600,
      restaurante: 'Moqueca da Praia',
    });
    const meuAntigo = await http()
      .get('/entregador/extrato?de=2020-01-01&ate=2020-01-31')
      .set('Authorization', joao)
      .expect(200);
    expect(meuAntigo.body).toMatchObject({ quantidade: 0, totalCentavos: 0 });
    // Quem não é entregador não tem extrato.
    await http()
      .get('/entregador/extrato')
      .set('Authorization', cliente)
      .expect(403);

    // O entregador não vê o extrato pelo painel do dono.
    await http()
      .get(`/restaurantes/meu/entregadores/${idJoao}/extrato`)
      .set('Authorization', joao)
      .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
  });
});
