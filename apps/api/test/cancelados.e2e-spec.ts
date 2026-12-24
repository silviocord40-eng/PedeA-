import { type Api, subirApi } from './apoio.js';

describe('cancelar e excluir pedidos com motivo', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  it('pede o motivo e mostra ao dono o que foi cancelado, por quem e por quê; o cliente não vê o motivo', async () => {
    const { http, entrar, montarLoja } = api;
    const loja = await montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await entrar('27966660061', 'Cliente');
    const ana = await loja.contratar('Ana Atendente', 'atendente', '27911110071');
    const novo = async () => (await loja.pedir(cliente, [{ itemId, quantidade: 2 }]).expect(201)).body.id as string;

    const a = await novo();
    const semMotivo = await loja.status(ana.token, a, { status: 'cancelado' }).expect(400);
    expect(semMotivo.body.message).toContain('Informe o motivo');
    await loja.status(ana.token, a, { status: 'cancelado', motivo: 'Acabou o gás' }).expect(200);

    const painel = await http().get('/restaurantes/meu/pedidos?todos=sim').set('Authorization', loja.dono).expect(200);
    expect(painel.body[0]).toMatchObject({ id: a, motivoCancelamento: 'Acabou o gás' });
    const doCliente = await http().get(`/pedidos/${a}`).set('Authorization', cliente).expect(200);
    expect(JSON.stringify(doCliente.body)).not.toContain('Acabou o gás');

    const b = await novo();
    await loja.excluir(loja.dono, b).expect(400);
    await loja.excluir(loja.dono, b, { motivo: 'Pedido repetido' }).expect(204);
    await http().get(`/pedidos/${b}`).set('Authorization', cliente).expect(404);

    const lista = await http().get('/restaurantes/meu/pedidos/cancelados').set('Authorization', loja.dono).expect(200);
    expect(lista.body).toHaveLength(2);
    expect(lista.body[0]).toMatchObject({
      tipo: 'excluido',
      numero: b.slice(0, 4).toUpperCase(),
      comandaNumero: 2,
      totalCentavos: 5000,
      itens: '2x X-Burguer',
      motivo: 'Pedido repetido',
      quem: 'Dono da Loja',
    });
    expect(lista.body[1]).toMatchObject({ tipo: 'cancelado', motivo: 'Acabou o gás', quem: 'Ana Atendente' });
    await http().get('/restaurantes/meu/pedidos/cancelados').set('Authorization', ana.token).expect(403);
  });

  it('um profissional só exclui se o dono liberar para ele', async () => {
    const { entrar, montarLoja } = api;
    const loja = await montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await entrar('27966660061', 'Cliente');
    const pedido = (await loja.pedir(cliente, [{ itemId, quantidade: 1 }]).expect(201)).body.id as string;
    const gerente = await loja.contratar('Gil', 'gerente', '27911110072');
    await loja.excluir(gerente.token, pedido, { motivo: 'Pedido repetido' }).expect(403);
    const bia = await loja.contratar('Bia', 'atendente', '27911110073', { areas: ['pedidos', 'excluir'] });
    await loja.excluir(bia.token, pedido, { motivo: 'Pedido repetido' }).expect(204);
  });
});
