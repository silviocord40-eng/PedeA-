import { type Api, subirApi } from './apoio.js';

describe('estoque dos produtos', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  async function preparar() {
    const loja = await api.montarLoja();
    const refri = await loja.criarItem({ nome: 'Refrigerante', precoCentavos: 700, estoque: 3 });
    const lanche = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await api.entrar('27966660061', 'Cliente');
    const estoque = async () => {
      const c = await api.http().get('/restaurantes/meu/cardapio').set('Authorization', loja.dono).expect(200);
      return c.body.semCategoria.find((i: { id: string }) => i.id === refri).estoque as number | null;
    };
    const noCardapio = async () => {
      const c = await api.http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
      return c.body.semCategoria as Record<string, unknown>[];
    };
    return { ...loja, refri, lanche, cliente, estoque, noCardapio };
  }

  it('cada pedido baixa o estoque; no zero o produto some, e cancelar ou excluir devolve', async () => {
    const l = await preparar();
    expect((await l.noCardapio())[0]).not.toHaveProperty('estoque');

    // A soma das linhas não pode passar do estoque.
    const demais = await l
      .pedir(l.cliente, [{ itemId: l.refri, quantidade: 2 }, { itemId: l.refri, quantidade: 2 }])
      .expect(400);
    expect(demais.body.message).toContain('Só restam 3 unidades de "Refrigerante"');

    const a = await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 1 }, { itemId: l.lanche, quantidade: 1 }]).expect(201);
    expect(await l.estoque()).toBe(2);
    const b = await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 2 }]).expect(201);
    expect(await l.estoque()).toBe(0);
    expect((await l.noCardapio()).map((i) => i.nome)).toEqual(['X-Burguer']);
    const acabou = await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 1 }]).expect(400);
    expect(acabou.body.message).toContain('acabou');

    await l.status(l.dono, a.body.id, { status: 'cancelado', motivo: 'Cliente desistiu' }).expect(200);
    expect(await l.estoque()).toBe(1);
    // Excluir o que já foi cancelado não devolve de novo.
    await l.excluir(l.dono, a.body.id, { motivo: 'Limpeza' }).expect(204);
    expect(await l.estoque()).toBe(1);
    await l.excluir(l.dono, b.body.id, { motivo: 'Pedido repetido' }).expect(204);
    expect(await l.estoque()).toBe(3);
  });

  it('repor soma ao estoque de agora; produto sem controle não muda', async () => {
    const l = await preparar();
    const repor = (id: string, quantidade: number) =>
      api.http().post(`/restaurantes/meu/itens/${id}/estoque`).set('Authorization', l.dono).send({ quantidade });
    expect((await repor(l.refri, 24).expect(200)).body.estoque).toBe(27);
    await repor(l.refri, 0).expect(400);
    await repor(l.lanche, 5).expect(409);
    await api.http().patch(`/restaurantes/meu/itens/${l.refri}`).set('Authorization', l.dono).send({ estoque: null }).expect(200);
    await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 40 }]).expect(201);
    expect(await l.estoque()).toBeNull();
  });

  it('duas pessoas pedindo a última unidade ao mesmo tempo: só uma leva', async () => {
    const l = await preparar();
    await api.http().patch(`/restaurantes/meu/itens/${l.refri}`).set('Authorization', l.dono).send({ estoque: 1 }).expect(200);
    const respostas = await Promise.all(
      [1, 2, 3].map(async () => (await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 1 }])).status),
    );
    expect(respostas.filter((s) => s === 201)).toHaveLength(1);
    expect(await l.estoque()).toBe(0);
  });

  it('pago pelo app baixa quando o pagamento cai, e o pedido na mesa baixa na hora', async () => {
    const l = await preparar();
    const pix = await l.pedir(l.cliente, [{ itemId: l.refri, quantidade: 2 }], { formaPagamento: 'pix' }).expect(201);
    expect(await l.estoque()).toBe(3);
    const mesa = await api.http().post('/restaurantes/meu/mesas').set('Authorization', l.dono).send({ numero: '1' }).expect(201);
    await api
      .http()
      .post(`/restaurantes/meu/mesas/${mesa.body.id}/pedidos`)
      .set('Authorization', l.dono)
      .send({ itens: [{ itemId: l.refri, quantidade: 2 }] })
      .expect(201);
    expect(await l.estoque()).toBe(1);
    // Já pagou: o pedido entra mesmo faltando uma unidade, e a loja vê o estoque negativo.
    await api.http().post(`/pagamentos/simulado/${pix.body.pagamento.id}/confirmar`).expect(200);
    expect(await l.estoque()).toBe(-1);
    await l.status(l.dono, pix.body.id, { status: 'cancelado', motivo: 'Faltou refrigerante' }).expect(200);
    expect(await l.estoque()).toBe(1);
  });
});
