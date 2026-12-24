import { type Api, subirApi } from './apoio.js';
import { GatewayPagamento } from '../src/pagamentos/gateway.js';

describe('Pagamentos em Minha loja: pelo app, na entrega ou os dois', () => {
  let api: Api;

  beforeEach(async () => {
    process.env.ADMIN_TELEFONES = '+5527999990000';
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  /** Faz o gateway de teste exigir a conta da loja, como o Asaas. */
  const exigirConta = () => Object.assign(api.app.get(GatewayPagamento), { exigeContaRecebedor: true });
  const mudar = (quem: string, corpo: object) =>
    api.http().patch('/restaurantes/meu/recebimento').set('Authorization', quem).send(corpo);

  it('o cliente só paga do jeito que a loja deixou ligado', async () => {
    const loja = await api.montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await api.entrar('27966660061', 'Carla Souza');
    const itens = [{ itemId, quantidade: 1 }];
    const publico = async () => (await api.http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200)).body.restaurante;

    // Loja que nunca mexeu nisso continua com as duas formas.
    expect(await publico()).toMatchObject({ pagamentoOnline: true, pagamentoNaEntrega: true });

    const soApp = await mudar(loja.dono, { naEntrega: false }).expect(200);
    expect(soApp.body.formas).toEqual({ online: true, naEntrega: false });
    expect(await publico()).toMatchObject({ pagamentoOnline: true, pagamentoNaEntrega: false });
    await loja.pedir(cliente, itens, { formaPagamento: 'dinheiro' }).expect(409);
    await loja.pedir(cliente, itens, { formaPagamento: 'pix' }).expect(201);

    // Nunca fica sem nenhuma forma.
    await mudar(loja.dono, { online: false }).expect(400);

    await mudar(loja.dono, { online: false, naEntrega: true }).expect(200);
    expect(await publico()).toMatchObject({ pagamentoOnline: false, pagamentoNaEntrega: true });
    await loja.pedir(cliente, itens, { formaPagamento: 'pix' }).expect(409);
    await loja.pedir(cliente, itens, { formaPagamento: 'dinheiro' }).expect(201);
  });

  it('só o dono escolhe, mesmo que o profissional mexa em Minha loja', async () => {
    const loja = await api.montarLoja();
    const gerente = await loja.contratar('Gil Gerente', 'gerente', '27911110071');
    await mudar(gerente.token, { online: false }).expect(403);
  });

  it('com o Asaas, ligar pelo app pede a conta, e desconectar volta a receber na entrega', async () => {
    const loja = await api.montarLoja();
    exigirConta();
    const conta = () => api.http().get('/restaurantes/meu/recebimento').set('Authorization', loja.dono).expect(200);

    expect((await conta()).body.formas).toEqual({ online: false, naEntrega: true });
    await mudar(loja.dono, { online: true }).expect(409);
    await mudar(loja.dono, { naEntrega: false }).expect(400);

    const conectada = await api
      .http()
      .post('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .send({ contaId: 'carteira-da-loja-1' })
      .expect(201);
    expect(conectada.body.formas).toEqual({ online: true, naEntrega: true });
    await mudar(loja.dono, { naEntrega: false }).expect(200);

    const desligada = await api
      .http()
      .delete('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .expect(200);
    expect(desligada.body).toMatchObject({ ativo: false, formas: { online: false, naEntrega: true } });
  });
});
