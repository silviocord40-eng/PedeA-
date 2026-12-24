import { type Api, subirApi } from './apoio.js';

describe('Pagamentos em Minha loja: pelo app, na entrega ou os dois', () => {
  let api: Api;

  beforeEach(async () => {
    process.env.ADMIN_TELEFONES = '+5527999990000';
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  const mudar = (quem: string, corpo: object) =>
    api.http().patch('/restaurantes/meu/recebimento').set('Authorization', quem).send(corpo);

  it('o cliente só paga do jeito que a loja deixou ligado', async () => {
    const loja = await api.montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await api.entrar('27966660061', 'Carla Souza');
    const itens = [{ itemId, quantidade: 1 }];
    const publico = async () => (await api.http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200)).body.restaurante;

    expect(await publico()).toMatchObject({ pagamentoOnline: true, pagamentoNaEntrega: true });

    const soApp = await mudar(loja.dono, { naEntrega: false }).expect(200);
    expect(soApp.body.formas).toEqual({ online: true, naEntrega: false });
    expect(await publico()).toMatchObject({ pagamentoOnline: true, pagamentoNaEntrega: false });
    await loja.pedir(cliente, itens, { formaPagamento: 'dinheiro' }).expect(409);
    await loja.pedir(cliente, itens, { formaPagamento: 'pix' }).expect(201);

    // Desmarcar tudo é escolha do dono: a loja para de receber pedidos de entrega e retirada.
    const nenhuma = await mudar(loja.dono, { online: false }).expect(200);
    expect(nenhuma.body.formas).toEqual({ online: false, naEntrega: false });
    expect(await publico()).toMatchObject({ pagamentoOnline: false, pagamentoNaEntrega: false });
    for (const formaPagamento of ['pix', 'dinheiro']) {
      const recusado = await loja.pedir(cliente, itens, { formaPagamento }).expect(409);
      expect(recusado.body.message).toContain('ainda não escolheu como receber');
    }

    await mudar(loja.dono, { naEntrega: true }).expect(200);
    expect(await publico()).toMatchObject({ pagamentoOnline: false, pagamentoNaEntrega: true });
    await loja.pedir(cliente, itens, { formaPagamento: 'pix' }).expect(409);
    await loja.pedir(cliente, itens, { formaPagamento: 'dinheiro' }).expect(201);
  });

  it('loja nova começa com as formas desmarcadas', async () => {
    const dono = await api.entrar('27955550061', 'Dono da Loja');
    await api
      .http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso Burguer', cnpj: '11.222.333/0001-81', telefone: '27955550061', endereco: 'Rua A, 1' })
      .expect(201);
    const pagamentos = await api.http().get('/restaurantes/meu/recebimento').set('Authorization', dono).expect(200);
    expect(pagamentos.body.formas).toEqual({ online: false, naEntrega: false });
  });

  it('só o dono escolhe, mesmo que o profissional mexa em Minha loja', async () => {
    const loja = await api.montarLoja();
    const gerente = await loja.contratar('Gil Gerente', 'gerente', '27911110071');
    await mudar(gerente.token, { online: false }).expect(403);
  });
});
