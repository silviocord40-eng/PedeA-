import { eq } from 'drizzle-orm';
import { type Api, subirApi } from './apoio.js';
import { DB, type Db } from '../src/db/db.js';
import { contasMercadoPago, pagamentos, pedidos, restaurantes } from '../src/db/schema.js';
import { AsaasAntigo } from '../src/pagamentos/gateway-asaas.js';
import { HttpMercadoPago } from '../src/pagamentos/mercado-pago.js';
import { PedidosService } from '../src/pedidos/pedidos.service.js';

const CONTA = 987654;

interface PagamentoFalso {
  id: number;
  status: string;
  external_reference: string;
  collector_id: number;
  currency_id: string;
  transaction_amount: number;
  transaction_amount_refunded: number;
  payment_type_id: string;
}

/** Faz o papel do Mercado Pago: guarda as páginas abertas, os pagamentos e as devoluções. */
class MercadoPagoFalso extends HttpMercadoPago {
  paginas: { referencia: string; corpo: Record<string, any> }[] = [];
  pagamentos: PagamentoFalso[] = [];
  devolucoes: { id: string; chave: string }[] = [];
  renovacoes = 0;
  tokenValido = 'token-1';
  aceitaRenovar = true;
  semSaldo = false;
  foraDoAr = false;

  pagar(pedidoId: string, extra: Partial<PagamentoFalso> = {}) {
    const pagina = this.paginas.find((p) => p.referencia === pedidoId)!;
    const p: PagamentoFalso = {
      id: 1000 + this.pagamentos.length,
      status: 'approved',
      external_reference: pedidoId,
      collector_id: CONTA,
      currency_id: 'BRL',
      transaction_amount: pagina.corpo.items[0].unit_price,
      transaction_amount_refunded: 0,
      payment_type_id: 'bank_transfer',
      ...extra,
    };
    this.pagamentos.push(p);
    return p;
  }

  override async enviar(endereco: string, init: RequestInit): Promise<Response> {
    const url = new URL(endereco);
    const corpo = init.body ? JSON.parse(init.body as string) : {};
    const cabecalho = init.headers as Record<string, string>;
    const responder = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status });
    if (this.foraDoAr) return responder({ message: 'indisponível' }, 503);

    if (url.pathname === '/oauth/token') {
      if (corpo.grant_type === 'refresh_token') {
        if (!this.aceitaRenovar) return responder({ message: 'invalid_grant' }, 400);
        this.renovacoes++;
        this.tokenValido = `token-${this.renovacoes + 1}`;
      } else if (corpo.code !== 'codigo-bom') return responder({ message: 'invalid_grant' }, 400);
      return responder({
        access_token: this.tokenValido,
        refresh_token: 'renova',
        expires_in: 180 * 24 * 3600,
        user_id: CONTA,
        live_mode: true,
      });
    }
    if (cabecalho.Authorization !== `Bearer ${this.tokenValido}`) return responder({ message: 'unauthorized' }, 401);
    if (url.pathname === '/users/me') return responder({ email: 'loja@exemplo.com' });
    if (url.pathname === '/checkout/preferences') {
      this.paginas.push({ referencia: corpo.external_reference, corpo });
      return responder({ id: `pref-${this.paginas.length}`, init_point: 'https://mercadopago.test/pagar' });
    }
    if (url.pathname === '/v1/payments/search') {
      const ref = url.searchParams.get('external_reference');
      return responder({ results: this.pagamentos.filter((p) => p.external_reference === ref).reverse() });
    }
    const [, id, devolver] = url.pathname.match(/^\/v1\/payments\/(\d+)(\/refunds)?$/) ?? [];
    const pagamento = this.pagamentos.find((p) => String(p.id) === id);
    if (!pagamento) return responder({ message: 'not found' }, 404);
    if (!devolver) return responder(pagamento);
    if (this.semSaldo) return responder({ message: 'Insufficient balance' }, 400);
    this.devolucoes.push({ id, chave: cabecalho['X-Idempotency-Key'] });
    pagamento.status = 'refunded';
    pagamento.transaction_amount_refunded = pagamento.transaction_amount;
    return responder({ id: 1, status: 'approved' }, 201);
  }
}

describe('pagamento pelo app com o Mercado Pago da loja', () => {
  let api: Api;
  let mp: MercadoPagoFalso;
  let db: Db;

  beforeEach(async () => {
    process.env.MERCADO_PAGO_CLIENT_ID = '123';
    process.env.MERCADO_PAGO_CLIENT_SECRET = 'segredo-da-aplicacao';
    process.env.ASAAS_API_KEY = 'chave-antiga';
    process.env.ASAAS_WEBHOOK_TOKEN = 'token-do-webhook-antigo';
    mp = new MercadoPagoFalso();
    api = await subirApi(mp);
    db = api.app.get<Db>(DB);
  });

  afterEach(async () => {
    await api.app.close();
    for (const v of ['MERCADO_PAGO_CLIENT_ID', 'MERCADO_PAGO_CLIENT_SECRET', 'ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN'])
      delete process.env[v];
  });

  const recebimento = (quem: string, metodo: 'get' | 'patch' | 'post' | 'delete', caminho = '', corpo?: object) =>
    api.http()[metodo](`/restaurantes/meu/recebimento${caminho}`).set('Authorization', quem).send(corpo);

  async function conectar(dono: string) {
    const { body } = await recebimento(dono, 'post', '/conectar').expect(200);
    const state = new URL(body.url).searchParams.get('state')!;
    return recebimento(dono, 'post', '/concluir', { codigo: 'codigo-bom', state }).expect(200);
  }

  async function preparar() {
    const loja = await api.montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2590 });
    await conectar(loja.dono);
    const cliente = await api.entrar('27966660061', 'Carla Souza');
    const pedir = async () =>
      (await loja.pedir(cliente, [{ itemId, quantidade: 1 }], { formaPagamento: 'pix' }).expect(201)).body;
    const ver = async (id: string) =>
      (await api.http().get(`/pedidos/${id}`).set('Authorization', cliente).expect(200)).body;
    const pagamento = async (id: string) =>
      (await api.http().get(`/pedidos/${id}/pagamento`).set('Authorization', cliente).expect(200)).body;
    return { loja, itemId, cliente, pedir, ver, pagamento };
  }

  const avisar = (id: number | string, extra: object = {}) =>
    api
      .http()
      .post('/pagamentos/mercado-pago/webhook')
      .send({ type: 'payment', user_id: CONTA, data: { id: String(id) }, ...extra });

  it('o dono conecta a conta, e os tokens ficam cifrados', async () => {
    const loja = await api.montarLoja();
    const antes = await recebimento(loja.dono, 'get').expect(200);
    expect(antes.body).toMatchObject({
      ativo: false,
      disponivel: true,
      exigeConta: true,
      conta: null,
      formas: { online: false, naEntrega: true },
    });
    await recebimento(loja.dono, 'patch', '', { online: true }).expect(409);

    // O state é preso à loja e assinado.
    const { body } = await recebimento(loja.dono, 'post', '/conectar').expect(200);
    const url = new URL(body.url);
    expect(url.origin + url.pathname).toBe('https://auth.mercadopago.com/authorization');
    expect(url.searchParams.get('redirect_uri')).toMatch(/\/restaurante\/mercado-pago$/);
    const state = url.searchParams.get('state')!;
    await recebimento(loja.dono, 'post', '/concluir', { codigo: 'codigo-bom', state: `${state}x` }).expect(400);
    await recebimento(loja.dono, 'post', '/concluir', { codigo: 'codigo-ruim', state }).expect(400);

    const conectada = await conectar(loja.dono);
    expect(conectada.body).toMatchObject({
      ativo: true,
      conta: { nome: 'loja@exemplo.com', teste: false, precisaReconectar: false },
      formas: { online: true, naEntrega: true },
    });
    expect(JSON.stringify(conectada.body)).not.toContain('token-1');
    const [conta] = await db.select().from(contasMercadoPago);
    expect(conta.accessToken).not.toContain('token-1');

    // Só o dono.
    const gerente = await loja.contratar('Gil Gerente', 'gerente', '27911110071');
    await recebimento(gerente.token, 'get').expect(403);
    await recebimento(gerente.token, 'post', '/conectar').expect(403);

    const fora = await recebimento(loja.dono, 'delete').expect(200);
    expect(fora.body).toMatchObject({ ativo: false, conta: null, formas: { online: false, naEntrega: true } });
  });

  it('cobra na conta da loja, e o aviso do Mercado Pago libera o pedido uma vez só', async () => {
    const { pedir, ver, loja } = await preparar();
    const pedido = await pedir();
    expect(pedido.status).toBe('aguardando_pagamento');
    expect(pedido.pagamento).toMatchObject({ urlPagamento: 'https://mercadopago.test/pagar', simulado: false });
    expect(mp.paginas[0].corpo).toMatchObject({
      external_reference: pedido.id,
      statement_descriptor: 'GULOSO',
      items: [{ unit_price: 25.9, currency_id: 'BRL' }],
    });

    const pago = mp.pagar(pedido.id, { payment_type_id: 'credit_card' });
    // Aviso de outra conta, de outro assunto ou de pagamento que não existe não muda nada.
    await avisar(pago.id, { user_id: 111 }).expect(200);
    await avisar(pago.id, { type: 'plan' }).expect(200);
    await avisar(999999).expect(200);
    expect((await ver(pedido.id)).status).toBe('aguardando_pagamento');

    await Promise.all([avisar(pago.id).expect(200), avisar(pago.id).expect(200)]);
    // Escolheu cartão na página: é o que fica nos relatórios.
    expect(await ver(pedido.id)).toMatchObject({ status: 'aceito', formaPagamento: 'cartao' });

    await loja.status(loja.dono, pedido.id, { status: 'cancelado', motivo: 'Faltou ingrediente' }).expect(200);
    expect(mp.devolucoes).toHaveLength(1);
    expect(mp.devolucoes[0].id).toBe(String(pago.id));
  });

  it('sem o aviso, a tela do cliente confere sozinha: recusado, em análise e aprovado', async () => {
    const { pedir, ver, pagamento } = await preparar();
    const pedido = await pedir();
    const conferirDeNovo = () => db.update(pagamentos).set({ conferidoEm: null });

    expect((await pagamento(pedido.id)).status).toBe('pendente');
    mp.pagar(pedido.id, { status: 'rejected', payment_type_id: 'credit_card' });
    // Conferiu agora há pouco: não pergunta de novo a cada atualização da tela.
    expect((await pagamento(pedido.id)).status).toBe('pendente');
    await conferirDeNovo();
    expect((await pagamento(pedido.id)).status).toBe('falhou');
    const analise = mp.pagar(pedido.id, { status: 'in_process', payment_type_id: 'credit_card' });
    await conferirDeNovo();
    expect((await pagamento(pedido.id)).status).toBe('em_analise');
    analise.status = 'approved';
    await conferirDeNovo();
    expect((await pagamento(pedido.id)).status).toBe('paga');
    expect((await ver(pedido.id)).status).toBe('aceito');
  });

  it('devolve o que não vale: em dobro, valor errado e pago depois de cancelar', async () => {
    const { pedir, ver, cliente } = await preparar();
    const pedido = await pedir();
    const errado = mp.pagar(pedido.id, { transaction_amount: 1 });
    await avisar(errado.id).expect(200);
    expect((await ver(pedido.id)).status).toBe('aguardando_pagamento');
    const certo = mp.pagar(pedido.id);
    await avisar(certo.id).expect(200);
    const dobro = mp.pagar(pedido.id);
    await avisar(dobro.id).expect(200);
    expect(mp.devolucoes.map((d) => d.id)).toEqual([String(errado.id), String(dobro.id)]);
    expect((await ver(pedido.id)).status).toBe('aceito');

    const outro = await pedir();
    await api.http().post(`/pedidos/${outro.id}/cancelar`).set('Authorization', cliente).expect(200);
    const tarde = mp.pagar(outro.id);
    await avisar(tarde.id).expect(200);
    expect(mp.devolucoes.at(-1)!.id).toBe(String(tarde.id));
    expect((await ver(outro.id)).status).toBe('cancelado');
  });

  it('loja sem saldo: o cancelamento vale, a devolução fica pendente e é tentada de novo', async () => {
    const { pedir, loja, pagamento } = await preparar();
    const pedido = await pedir();
    await avisar(mp.pagar(pedido.id).id).expect(200);
    mp.semSaldo = true;
    await loja.status(loja.dono, pedido.id, { status: 'cancelado', motivo: 'Cozinha lotada' }).expect(200);
    expect((await pagamento(pedido.id)).status).toBe('estorno_pendente');
    const situacao = await recebimento(loja.dono, 'get').expect(200);
    expect(situacao.body.estornosPendentes).toEqual([
      { numero: pedido.numero, valorCentavos: 2590, motivo: 'Saldo insuficiente na conta do Mercado Pago.' },
    ]);
    await recebimento(loja.dono, 'delete').expect(409);
    await loja.excluir(loja.dono, pedido.id, { motivo: 'Pedido repetido' }).expect(409);

    mp.semSaldo = false;
    const servico = api.app.get(PedidosService);
    await servico.conferirPagamentos();
    expect(mp.devolucoes).toHaveLength(0); // acabou de tentar
    await db.update(pagamentos).set({ estornoTentadoEm: new Date(Date.now() - 7 * 3_600_000) });
    await servico.conferirPagamentos();
    expect(mp.devolucoes).toHaveLength(1);
    expect((await pagamento(pedido.id)).status).toBe('estornada');
  });

  it('a conferência acha o pagamento sem aviso e cancela o pedido que ninguém pagou', async () => {
    const { pedir, ver } = await preparar();
    const [pago, abandonado] = [await pedir(), await pedir()];
    mp.pagar(pago.id);
    await db.update(pagamentos).set({ criadoEm: new Date(Date.now() - 2 * 3_600_000) });
    await api.app.get(PedidosService).conferirPagamentos();
    expect((await ver(pago.id)).status).toBe('aceito');
    expect((await ver(abandonado.id)).status).toBe('cancelado');
  });

  it('token vencido é renovado; acesso recusado tira o pagamento pelo app do link até reconectar', async () => {
    const { pedir, loja, itemId, cliente } = await preparar();
    mp.tokenValido = 'outro';
    await pedir();
    expect(mp.renovacoes).toBe(1);

    mp.tokenValido = 'mais-um';
    mp.aceitaRenovar = false;
    const itens = [{ itemId, quantidade: 1 }];
    await loja.pedir(cliente, itens, { formaPagamento: 'pix' }).expect(503);
    const publico = await api.http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    expect(publico.body.restaurante).toMatchObject({ pagamentoOnline: false, pagamentoNaEntrega: true });
    expect((await recebimento(loja.dono, 'get').expect(200)).body).toMatchObject({
      ativo: false,
      conta: { precisaReconectar: true },
    });

    mp.aceitaRenovar = true;
    expect((await conectar(loja.dono)).body).toMatchObject({ ativo: true, formas: { online: true } });
  });

  it('Mercado Pago fora do ar: o pedido é cancelado, e o aviso é recusado para vir de novo', async () => {
    const { pedir, loja, itemId, cliente } = await preparar();
    const pedido = await pedir();
    const pago = mp.pagar(pedido.id);
    mp.foraDoAr = true;
    await avisar(pago.id).expect(500);
    const res = await loja.pedir(cliente, [{ itemId, quantidade: 1 }], { formaPagamento: 'pix' }).expect(503);
    expect(res.body.message).toContain('fora do ar');
  });

  it('loja que só tinha conta no Asaas recebe na entrega até conectar o Mercado Pago', async () => {
    const loja = await api.montarLoja();
    await db
      .update(restaurantes)
      .set({ contaGatewayId: 'carteira-antiga', recebeOnline: true, recebeNaEntrega: false })
      .where(eq(restaurantes.id, loja.lojaId));
    expect((await recebimento(loja.dono, 'get').expect(200)).body).toMatchObject({
      ativo: false,
      formas: { online: false, naEntrega: true },
    });
  });

  it('o que foi cobrado pelo Asaas termina pelo Asaas', async () => {
    const { pedir, ver, loja } = await preparar();
    const pedido = await pedir();
    await db.update(pagamentos).set({ gateway: 'asaas', gatewayId: 'pay_1' });
    await db.update(pedidos).set({ pagamentoGatewayId: 'pay_1' }).where(eq(pedidos.id, pedido.id));

    const webhook = (token: string) =>
      api
        .http()
        .post('/pagamentos/asaas/webhook')
        .set('asaas-access-token', token)
        .send({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } });
    await webhook('errado').expect(401);
    await webhook('token-do-webhook-antigo').expect(200);
    expect((await ver(pedido.id)).status).toBe('aceito');

    const chamadas: string[] = [];
    Object.assign(api.app.get(AsaasAntigo), {
      http: async (url: string) => {
        chamadas.push(url);
        return new Response('{}');
      },
    });
    await loja.status(loja.dono, pedido.id, { status: 'cancelado', motivo: 'Faltou ingrediente' }).expect(200);
    expect(chamadas).toEqual(['https://api-sandbox.asaas.com/v3/payments/pay_1/refund']);
    expect(mp.devolucoes).toHaveLength(0);
  });
});
