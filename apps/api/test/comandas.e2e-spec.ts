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

type Comanda = {
  id: string;
  numero: number;
  situacao: string;
  forma: string | null;
  formaSugerida: string | null;
  valorCentavos: number;
  trocoCentavos: number | null;
  pedido: { id: string; modo: string; mesa: string | null; itens: unknown[] };
};

describe('comanda de cada pedido para o caixa', () => {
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

  async function preparar() {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550061', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso Burguer', cnpj: '11.222.333/0001-81', telefone: '27955550061', endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true, taxaEntregaCentavos: 500 }).expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X-Burguer', precoCentavos: 2500 })
      .expect(201);
    const cliente = await entrar('27966660061', 'Cliente');
    const pedir = (corpo: object) =>
      http()
        .post('/pedidos')
        .set('Authorization', cliente)
        .send({ restauranteId: r.body.id, endereco: 'Rua Sete, 10', itens: [{ itemId: item.body.id, quantidade: 1 }], ...corpo })
        .expect(201);
    const comandas = async (quem = dono) => {
      const res = await http().get('/restaurantes/meu/comandas').set('Authorization', quem).expect(200);
      return res.body as { comandas: Comanda[]; resumo: Record<string, any> };
    };
    const daComanda = async (pedidoId: string) => (await comandas()).comandas.find((c) => c.pedido.id === pedidoId)!;
    const status = async (pedidoId: string, ...lista: string[]) => {
      for (const s of lista) {
        await http().post(`/restaurantes/meu/pedidos/${pedidoId}/status`).set('Authorization', dono).send({ status: s, motivo: 'Cliente desistiu' }).expect(200);
      }
    };
    return { dono, itemId: item.body.id as string, pedir, comandas, daComanda, status };
  }

  it('cada pedido que chega ganha uma comanda numerada; o caixa fecha com a forma e o troco', async () => {
    const { dono, pedir, comandas, daComanda, status } = await preparar();

    const dinheiro = await pedir({ formaPagamento: 'dinheiro', trocoParaCentavos: 5000 });
    const pix = await pedir({ formaPagamento: 'pix' });
    // Pix ainda não pago: o pedido não chegou ao restaurante, então não tem comanda.
    expect((await comandas()).comandas).toHaveLength(1);
    await http().post(`/pagamentos/simulado/${pix.body.pagamento.id}/confirmar`).expect(200);
    const debito = await pedir({ formaPagamento: 'debito' });

    const lista = (await comandas()).comandas;
    expect(lista.map((c) => [c.numero, c.situacao, c.formaSugerida])).toEqual([
      [3, 'aberta', 'debito'],
      [2, 'aberta', 'app'],
      [1, 'aberta', 'dinheiro'],
    ]);
    expect(lista[2]).toMatchObject({ valorCentavos: 3000, pedido: { modo: 'delivery', mesa: null } });
    expect(lista[2].pedido.itens).toHaveLength(1);

    // O painel de pedidos mostra o número da comanda.
    const painel = await http().get('/restaurantes/meu/pedidos').set('Authorization', dono).expect(200);
    expect(painel.body.find((p: { id: string }) => p.id === dinheiro.body.id).comanda).toMatchObject({ numero: 1, situacao: 'aberta' });

    // Pedido cancelado: a comanda é cancelada junto.
    await status(debito.body.id, 'cancelado');
    expect((await daComanda(debito.body.id)).situacao).toBe('cancelada');
    const cancelada = await daComanda(debito.body.id);
    await http().post(`/restaurantes/meu/comandas/${cancelada.id}/fechar`).set('Authorization', dono).send({}).expect(409);

    // Dinheiro: recebeu R$ 50,00, troco de R$ 20,00. Valor menor que o total é recusado.
    const c1 = await daComanda(dinheiro.body.id);
    await http()
      .post(`/restaurantes/meu/comandas/${c1.id}/fechar`)
      .set('Authorization', dono)
      .send({ forma: 'dinheiro', recebidoCentavos: 2000 })
      .expect(400);
    const fechada = await http()
      .post(`/restaurantes/meu/comandas/${c1.id}/fechar`)
      .set('Authorization', dono)
      .send({ forma: 'dinheiro', recebidoCentavos: 5000 })
      .expect(200);
    expect(fechada.body).toMatchObject({ situacao: 'fechada', forma: 'dinheiro', recebidoCentavos: 5000, trocoCentavos: 2000 });
    await http().post(`/restaurantes/meu/comandas/${c1.id}/fechar`).set('Authorization', dono).send({}).expect(409);

    // Pago pelo app: fecha como "app", mesmo que o caixa escolha outra forma.
    const c2 = await daComanda(pix.body.id);
    const app2 = await http()
      .post(`/restaurantes/meu/comandas/${c2.id}/fechar`)
      .set('Authorization', dono)
      .send({ forma: 'dinheiro' })
      .expect(200);
    expect(app2.body.forma).toBe('app');

    const { resumo } = await comandas();
    expect(resumo).toMatchObject({
      abertas: { quantidade: 0, totalCentavos: 0 },
      fechadas: { quantidade: 2, totalCentavos: 6000 },
      canceladas: 1,
      porForma: { dinheiro: { quantidade: 1, totalCentavos: 3000 }, app: { quantidade: 1, totalCentavos: 3000 } },
      trocoCentavos: 2000,
    });

    // Fechou errado: reabre e fecha de novo.
    await http().post(`/restaurantes/meu/comandas/${c1.id}/reabrir`).set('Authorization', dono).expect(200);
    expect((await daComanda(dinheiro.body.id))).toMatchObject({ situacao: 'aberta', forma: null, trocoCentavos: null });
    await http().post(`/restaurantes/meu/comandas/${c1.id}/fechar`).set('Authorization', dono).send({ forma: 'pix' }).expect(200);
  });

  it('mesa: cada pedido tem sua comanda; fechar a última libera a mesa, ou a conta fecha todas de uma vez', async () => {
    const { dono, itemId, comandas, daComanda, status } = await preparar();
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '7' }).expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    const a = await http().post(`/mesas/${codigo}/pedidos`).send({ nome: 'Ana', itens: [{ itemId }] }).expect(201);
    const b = await http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId, quantidade: 2 }] }).expect(201);

    const ca = await daComanda(a.body.id);
    expect(ca).toMatchObject({ numero: 1, formaSugerida: null, valorCentavos: 2500, pedido: { modo: 'mesa', mesa: '7' } });
    // Mesa: o caixa precisa dizer como recebeu; "app" não vale.
    await http().post(`/restaurantes/meu/comandas/${ca.id}/fechar`).set('Authorization', dono).send({}).expect(400);
    await http().post(`/restaurantes/meu/comandas/${ca.id}/fechar`).set('Authorization', dono).send({ forma: 'app' }).expect(400);
    await http().post(`/restaurantes/meu/comandas/${ca.id}/fechar`).set('Authorization', dono).send({ forma: 'credito' }).expect(200);

    await status(a.body.id, 'em_preparo', 'pronto', 'servido');
    await status(b.body.id, 'em_preparo', 'pronto', 'servido');
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.conta).not.toBeNull();
    const cb = await daComanda(b.body.id);
    await http().post(`/restaurantes/meu/comandas/${cb.id}/fechar`).set('Authorization', dono).send({ forma: 'pix' }).expect(200);
    // Todas as comandas pagas e nada em andamento: a mesa fica livre.
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.conta).toBeNull();

    // Nova conta na mesa, fechada de uma vez pela tela de mesas, com a forma.
    const c = await http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId }] }).expect(201);
    await status(c.body.id, 'em_preparo', 'pronto', 'servido');
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.body.id}/fechar-conta`)
      .set('Authorization', dono)
      .send({ forma: 'debito' })
      .expect(200);
    expect(await daComanda(c.body.id)).toMatchObject({ numero: 3, situacao: 'fechada', forma: 'debito' });
    expect((await comandas()).resumo.porForma).toMatchObject({
      credito: { quantidade: 1 },
      pix: { quantidade: 1 },
      debito: { quantidade: 1 },
    });
  });

  it('sem o dono liberar, só ele exclui um pedido, e a comanda sai junto; pedido pago pelo app precisa ser cancelado antes', async () => {
    const { dono, pedir, comandas, status } = await preparar();
    const dinheiro = await pedir({ formaPagamento: 'dinheiro' });
    const pix = await pedir({ formaPagamento: 'pix' });
    await http().post(`/pagamentos/simulado/${pix.body.pagamento.id}/confirmar`).expect(200);
    expect((await comandas()).comandas).toHaveLength(2);

    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Beto', cargo: 'caixa', telefone: '27911110071', senha: 'segredo1' })
      .expect(201);
    const caixa = `Bearer ${(await http().post('/auth/login').send({ telefone: '27911110071', senha: 'segredo1' }).expect(200)).body.token}`;
    await http().delete(`/restaurantes/meu/pedidos/${dinheiro.body.id}`).set('Authorization', caixa).expect(403);

    // Outro restaurante não acha o pedido.
    const outro = await entrar('27955550072', 'Outro dono');
    await http()
      .post('/restaurantes')
      .set('Authorization', outro)
      .send({ nome: 'Outra Loja', cnpj: '11.444.777/0001-61', telefone: '27955550072', endereco: 'Rua B, 2' })
      .expect(201);
    await http().delete(`/restaurantes/meu/pedidos/${dinheiro.body.id}`).set('Authorization', outro).send({ motivo: 'Pedido repetido' }).expect(404);

    await http().delete(`/restaurantes/meu/pedidos/${dinheiro.body.id}`).set('Authorization', dono).send({ motivo: 'Pedido repetido' }).expect(204);
    expect((await comandas()).comandas.map((c) => c.pedido.id)).toEqual([pix.body.id]);
    const painel = await http().get('/restaurantes/meu/pedidos?todos=sim').set('Authorization', dono).expect(200);
    expect(painel.body.map((p: { id: string }) => p.id)).not.toContain(dinheiro.body.id);
    await http().delete(`/restaurantes/meu/pedidos/${dinheiro.body.id}`).set('Authorization', dono).send({ motivo: 'Pedido repetido' }).expect(404);

    // Pago pelo app: cancelar estorna, e só então dá para excluir.
    await http().delete(`/restaurantes/meu/pedidos/${pix.body.id}`).set('Authorization', dono).send({ motivo: 'Pedido repetido' }).expect(409);
    await status(pix.body.id, 'cancelado');
    await http().delete(`/restaurantes/meu/pedidos/${pix.body.id}`).set('Authorization', dono).send({ motivo: 'Pedido repetido' }).expect(204);
    expect((await comandas()).comandas).toHaveLength(0);

    // Pedido pago e já entregue não pode ser excluído.
    const retirado = await pedir({ formaPagamento: 'debito', tipo: 'retirada' });
    await status(retirado.body.id, 'em_preparo', 'pronto', 'entregue');
    const negado = await http().delete(`/restaurantes/meu/pedidos/${retirado.body.id}`).set('Authorization', dono).send({ motivo: 'Pedido repetido' }).expect(409);
    expect(negado.body.message).toBe('Pedido pago e já entregue não pode ser excluído.');
  });

  it('mesa: pedido de quem está logado no app entra em Meus pedidos; sem login, pede do mesmo jeito', async () => {
    const { dono, itemId } = await preparar();
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '3' }).expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    const cliente = await entrar('27966660081', 'Maria');

    const logado = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .set('Authorization', cliente)
      .send({ itens: [{ itemId }] })
      .expect(201);
    await http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId }] }).expect(201);
    // Token vencido ou inválido não impede o pedido.
    await http().post(`/mesas/${codigo}/pedidos`).set('Authorization', 'Bearer invalido').send({ itens: [{ itemId }] }).expect(201);

    const meus = await http().get('/pedidos').set('Authorization', cliente).expect(200);
    expect(meus.body.map((p: { id: string; modo: string }) => [p.id, p.modo])).toEqual([[logado.body.id, 'mesa']]);
  });

  it('o caixa acessa as comandas; o garçom, não', async () => {
    const { dono, pedir, comandas } = await preparar();
    await pedir({ formaPagamento: 'dinheiro' });
    for (const [nome, cargo, telefone] of [
      ['Beto', 'caixa', '27911110061'],
      ['Ana', 'garcom', '27911110062'],
    ]) {
      await http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', dono)
        .send({ nome, cargo, telefone, senha: 'segredo1' })
        .expect(201);
    }
    const login = async (telefone: string) =>
      `Bearer ${(await http().post('/auth/login').send({ telefone, senha: 'segredo1' }).expect(200)).body.token}`;
    const caixa = await login('27911110061');
    const garcom = await login('27911110062');

    const meu = await http().get('/restaurantes/meu').set('Authorization', caixa).expect(200);
    expect(meu.body.acesso.areas).toContain('caixa');
    const [comanda] = (await comandas(caixa)).comandas;
    await http().post(`/restaurantes/meu/comandas/${comanda.id}/fechar`).set('Authorization', caixa).send({}).expect(200);

    await http().get('/restaurantes/meu/comandas').set('Authorization', garcom).expect(403);
    await http().post(`/restaurantes/meu/comandas/${comanda.id}/reabrir`).set('Authorization', garcom).expect(403);
  });

  it('fechamento de caixa: abre com o fundo de troco, confere o contado com o esperado e guarda o histórico', async () => {
    const { dono, pedir, daComanda } = await preparar();
    const caixa = async () => (await http().get('/restaurantes/meu/caixa').set('Authorization', dono).expect(200)).body;
    const fecharComanda = async (pedidoId: string, corpo: object = {}) =>
      http()
        .post(`/restaurantes/meu/comandas/${(await daComanda(pedidoId)).id}/fechar`)
        .set('Authorization', dono)
        .send(corpo)
        .expect(200);
    expect(await caixa()).toMatchObject({ aberto: null, fechamentos: [], temComandasAbertas: false });

    // Recebida antes de abrir o caixa: entra no caixa que abrir hoje.
    const antes = await pedir({ formaPagamento: 'dinheiro' });
    await fecharComanda(antes.body.id);

    await http().post('/restaurantes/meu/caixa/fechar').set('Authorization', dono).send({ contado: { dinheiro: 0 } }).expect(409);
    const aberto = await http()
      .post('/restaurantes/meu/caixa/abrir')
      .set('Authorization', dono)
      .send({ valorInicialCentavos: 10000 })
      .expect(201);
    expect(aberto.body).toMatchObject({ valorInicialCentavos: 10000, fechadoEm: null, esperado: { dinheiro: 13000, comandas: 1 } });
    await http().post('/restaurantes/meu/caixa/abrir').set('Authorization', dono).send({}).expect(409);

    const debito = await pedir({ formaPagamento: 'debito' });
    await fecharComanda(debito.body.id);
    const pix = await pedir({ formaPagamento: 'pix' });
    await http().post(`/pagamentos/simulado/${pix.body.pagamento.id}/confirmar`).expect(200);
    await fecharComanda(pix.body.id);
    await pedir({ formaPagamento: 'dinheiro' }); // fica aberta

    const agora = await caixa();
    expect(agora.temComandasAbertas).toBe(true);
    expect(agora.aberto.esperado).toMatchObject({ dinheiro: 13000, debito: 3000, credito: 0, pix: 0, app: 3000, vendasCentavos: 9000, comandas: 3 });

    // Faltaram R$ 5,00 no dinheiro; o débito bateu; crédito e Pix não foram contados.
    await http().post('/restaurantes/meu/caixa/fechar').set('Authorization', dono).send({ contado: { debito: 3000 } }).expect(400);
    const fechado = await http()
      .post('/restaurantes/meu/caixa/fechar')
      .set('Authorization', dono)
      .send({ contado: { dinheiro: 12500, debito: 3000 }, observacao: 'Faltou troco' })
      .expect(200);
    expect(fechado.body).toMatchObject({
      observacao: 'Faltou troco',
      fechadoPorNome: 'Dono',
      contado: { dinheiro: 12500, debito: 3000, credito: null, pix: null },
      diferenca: { porForma: { dinheiro: -500, debito: 0, credito: null, pix: null }, totalCentavos: -500 },
    });
    expect(fechado.body.fechadoEm).toBeTruthy();

    // Comanda de caixa fechado não reabre.
    await http()
      .post(`/restaurantes/meu/comandas/${(await daComanda(debito.body.id)).id}/reabrir`)
      .set('Authorization', dono)
      .expect(409);

    // Recebida com o caixa fechado: entra no próximo caixa.
    const depois = await pedir({ formaPagamento: 'credito_entrega' });
    await fecharComanda(depois.body.id);
    const final = await caixa();
    expect(final.aberto).toBeNull();
    expect(final.fechamentos).toHaveLength(1);
    const novo = await http().post('/restaurantes/meu/caixa/abrir').set('Authorization', dono).send({}).expect(201);
    expect(novo.body.esperado).toMatchObject({ dinheiro: 0, credito: 3000, comandas: 1 });
  });

  it('mesa: o cliente vê tudo o que consumiu e pede para fechar a comanda pelo QR Code', async () => {
    const { dono, itemId, daComanda } = await preparar();
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '9' }).expect(201);
    const codigo = mesa.body.link.split('/').at(-1);
    await http().post(`/mesas/${codigo}/fechar-comanda`).send({}).expect(400); // sem pedidos ainda

    const a = await http().post(`/mesas/${codigo}/pedidos`).send({ nome: 'Ana', itens: [{ itemId, quantidade: 2 }] }).expect(201);
    await http().post(`/mesas/${codigo}/pedidos`).send({ nome: 'Bia', itens: [{ itemId }] }).expect(201);

    const pagina = await http().get(`/mesas/${codigo}`).expect(200);
    expect(pagina.body.conta).toMatchObject({
      totalCentavos: 7500,
      fechamentoPedidoEm: null,
      itens: [{ nome: 'X-Burguer', quantidade: 3, precoUnitarioCentavos: 2500, totalCentavos: 7500 }],
    });

    await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'app' }).expect(400);
    const pediu = await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'pix' }).expect(200);
    expect(pediu.body.conta.fechamentoPedidoEm).toBeTruthy();
    expect(pediu.body.conta.formaPreferida).toBe('pix');

    // O caixa vê o pedido de fechamento e a forma já vem escolhida.
    const comanda = await daComanda(a.body.id);
    expect(comanda.formaSugerida).toBe('pix');
    expect((comanda as unknown as { fechamentoPedidoEm: string }).fechamentoPedidoEm).toBeTruthy();
    const mesas = await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200);
    expect(mesas.body[0].conta.fechamentoPedidoEm).toBeTruthy();

    // Pediu mais depois: a comanda volta a ficar aberta para consumo.
    await http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId }] }).expect(201);
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.conta.fechamentoPedidoEm).toBeNull();
  });
});
