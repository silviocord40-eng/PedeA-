import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';
import {
  type CobrancaCriada,
  type DadosRecebedor,
  GatewayPagamento,
  type NovaCobranca,
} from '../src/pagamentos/gateway.js';

class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

/** Faz o papel do Asaas: exige CPF e conta do restaurante, e guarda o que recebeu. */
class AsaasDeTeste extends GatewayPagamento {
  readonly nome = 'asaas';
  readonly exigeCpf = true;
  readonly exigeContaRecebedor = true;
  cobrancas: NovaCobranca[] = [];
  contas: DadosRecebedor[] = [];
  estornos: string[] = [];

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    this.cobrancas.push(c);
    return {
      gatewayId: `pay_${this.cobrancas.length}`,
      pixCopiaECola: c.forma === 'pix' ? '00020126PIX' : undefined,
      urlPagamento: `https://sandbox.asaas.com/i/${this.cobrancas.length}`,
      gatewayClienteId: c.pagador.gatewayClienteId ?? 'cus_1',
    };
  }
  async estornar(gatewayId: string) {
    this.estornos.push(gatewayId);
  }
  async criarContaRecebedor(d: DadosRecebedor) {
    this.contas.push(d);
    return { contaId: 'b0e7a7d1-wallet-moqueca' };
  }
}

const TOKEN = 'token-do-webhook-de-teste-123';

describe('pagamento pelo app com repasse ao restaurante', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  let gateway: AsaasDeTeste;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    process.env.GATEWAY_PAGAMENTO = 'asaas';
    process.env.ASAAS_API_KEY = 'chave-de-teste';
    process.env.ASAAS_WEBHOOK_TOKEN = TOKEN;
    sms = new SmsDeTeste();
    gateway = new AsaasDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .overrideProvider(GatewayPagamento)
      .useValue(gateway)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    delete process.env.GATEWAY_PAGAMENTO;
    delete process.env.ASAAS_API_KEY;
    delete process.env.ASAAS_WEBHOOK_TOKEN;
  });

  async function entrar(celular: string, nome: string): Promise<string> {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    const res = await http()
      .post('/auth/entrar')
      .send({ telefone: celular, codigo: sms.ultimo.get(`+55${celular}`), nome })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function montarLoja() {
    const dono = await entrar('27998887766', 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca da Praia', cnpj: '11.222.333/0001-81', telefone: '27998887766', endereco: 'Praia da Costa' })
      .expect(201);
    const admin = await entrar('27999990000', 'Admin');
    await http().post(`/admin/restaurantes/${loja.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca', precoCentavos: 8990 })
      .expect(201);
    return { dono, lojaId: loja.body.id as string, itemId: item.body.id as string };
  }

  const pedidoPix = (lojaId: string, itemId: string, extra: Record<string, unknown> = {}) => ({
    restauranteId: lojaId,
    tipo: 'retirada',
    formaPagamento: 'pix',
    itens: [{ itemId, quantidade: 1 }],
    ...extra,
  });

  it('o restaurante abre a conta de recebimento e o Pix do pedido vai para ela', async () => {
    const loja = await montarLoja();
    const cliente = await entrar('27911112222', 'Cliente');

    // Sem conta de recebimento: o app não oferece Pix/cartão e a API recusa.
    const antes = await http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    expect(antes.body.restaurante).toMatchObject({ pagamentoOnline: false, cpfNoPagamentoOnline: true });
    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(pedidoPix(loja.lojaId, loja.itemId, { cpf: '529.982.247-25' }))
      .expect(409);
    // Pagar na retirada continua funcionando.
    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({ ...pedidoPix(loja.lojaId, loja.itemId), formaPagamento: 'debito' })
      .expect(201);

    const situacao = await http().get('/restaurantes/meu/recebimento').set('Authorization', loja.dono).expect(200);
    expect(situacao.body).toMatchObject({ ativo: false, exigeConta: true });

    // CNPJ precisa do tipo de empresa.
    const formulario = {
      email: 'financeiro@moqueca.com.br',
      faturamentoMensalCentavos: 3_000_000,
      cep: '29101-010',
      endereco: 'Av. Antônio Gil Veloso',
      numero: '100',
      bairro: 'Praia da Costa',
    };
    await http().post('/restaurantes/meu/recebimento').set('Authorization', loja.dono).send(formulario).expect(400);
    const aberta = await http()
      .post('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .send({ ...formulario, tipoEmpresa: 'LIMITED' })
      .expect(201);
    expect(aberta.body).toMatchObject({ ativo: true, contaId: 'b0e7a7d1-wallet-moqueca', email: 'financeiro@moqueca.com.br' });
    expect(gateway.contas[0]).toMatchObject({
      nome: 'Moqueca da Praia',
      cpfCnpj: '11222333000181',
      celular: '+5527998887766',
      cep: '29101010',
      tipoEmpresa: 'LIMITED',
    });
    await http()
      .post('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .send({ ...formulario, tipoEmpresa: 'LIMITED' })
      .expect(409);

    const depois = await http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    expect(depois.body.restaurante.pagamentoOnline).toBe(true);

    // CPF é obrigatório e precisa ser válido.
    await http().post('/pedidos').set('Authorization', cliente).send(pedidoPix(loja.lojaId, loja.itemId)).expect(400);
    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(pedidoPix(loja.lojaId, loja.itemId, { cpf: '111.111.111-11' }))
      .expect(400);

    const criado = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(pedidoPix(loja.lojaId, loja.itemId, { cpf: '529.982.247-25' }))
      .expect(201);
    expect(criado.body.status).toBe('aguardando_pagamento');
    expect(criado.body.pagamento).toMatchObject({ pixCopiaECola: '00020126PIX', simulado: false });
    expect(gateway.cobrancas.at(-1)).toMatchObject({
      valorCentavos: 8990,
      contaRecebedorId: 'b0e7a7d1-wallet-moqueca',
      pagador: { cpf: '52998224725', gatewayClienteId: null },
    });

    // O CPF fica salvo (sem aparecer para o app) e o cadastro no gateway é reaproveitado.
    const eu = await http().get('/auth/eu').set('Authorization', cliente).expect(200);
    expect(eu.body).toMatchObject({ temCpf: true });
    expect(eu.body.cpf).toBeUndefined();
    await http().post('/pedidos').set('Authorization', cliente).send(pedidoPix(loja.lojaId, loja.itemId)).expect(201);
    expect(gateway.cobrancas.at(-1)!.pagador).toMatchObject({ cpf: '52998224725', gatewayClienteId: 'cus_1' });

    // Simulador desligado com gateway real.
    await http().post(`/pagamentos/simulado/${criado.body.pagamento.id}/confirmar`).expect(403);

    // Webhook do Asaas: token errado é recusado; o certo libera o pedido para o restaurante.
    const aviso = { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } };
    await http().post('/pagamentos/asaas/webhook').send(aviso).expect(401);
    await http().post('/pagamentos/asaas/webhook').set('asaas-access-token', 'errado').send(aviso).expect(401);
    await http().post('/pagamentos/asaas/webhook').set('asaas-access-token', TOKEN).send(aviso).expect(200);
    // Repetido e de cobrança desconhecida: responde 200 para o Asaas não pausar a fila.
    await http().post('/pagamentos/asaas/webhook').set('asaas-access-token', TOKEN).send(aviso).expect(200);
    await http()
      .post('/pagamentos/asaas/webhook')
      .set('asaas-access-token', TOKEN)
      .send({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_outro' } })
      .expect(200);

    const pedido = await http().get(`/pedidos/${criado.body.id}`).set('Authorization', cliente).expect(200);
    expect(pedido.body.status).toBe('aceito');

    // O restaurante cancela o pedido pago: o estorno desfaz o repasse.
    await http()
      .post(`/restaurantes/meu/pedidos/${criado.body.id}/status`)
      .set('Authorization', loja.dono)
      .send({ status: 'cancelado', motivo: 'Faltou ingrediente' })
      .expect(200);
    expect(gateway.estornos).toEqual(['pay_1']);
  });

  it('cartão recusado ou em análise aparece para o cliente, que ainda pode pagar', async () => {
    const loja = await montarLoja();
    await http()
      .post('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .send({
        email: 'financeiro@moqueca.com.br',
        faturamentoMensalCentavos: 3_000_000,
        cep: '29101-010',
        endereco: 'Av. Antônio Gil Veloso',
        numero: '100',
        bairro: 'Praia da Costa',
        tipoEmpresa: 'LIMITED',
      })
      .expect(201);
    const cliente = await entrar('27911112222', 'Cliente');
    const pedido = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(pedidoPix(loja.lojaId, loja.itemId, { formaPagamento: 'cartao', cpf: '529.982.247-25' }))
      .expect(201);
    const aviso = (event: string) =>
      http()
        .post('/pagamentos/asaas/webhook')
        .set('asaas-access-token', TOKEN)
        .send({ event, payment: { id: 'pay_1' } })
        .expect(200);
    const situacao = async () =>
      (await http().get(`/pedidos/${pedido.body.id}/pagamento`).set('Authorization', cliente).expect(200)).body.status;

    await aviso('PAYMENT_AWAITING_RISK_ANALYSIS');
    expect(await situacao()).toBe('em_analise');
    await aviso('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED');
    expect(await situacao()).toBe('falhou');
    // Tentou de novo com outro cartão e passou: o pedido segue para a cozinha.
    await aviso('PAYMENT_CONFIRMED');
    expect(await situacao()).toBe('paga');
    const pago = await http().get(`/pedidos/${pedido.body.id}`).set('Authorization', cliente).expect(200);
    expect(pago.body.status).toBe('aceito');
    // Aviso atrasado não desfaz o pagamento.
    await aviso('PAYMENT_CREDIT_CARD_CAPTURE_REFUSED');
    expect(await situacao()).toBe('paga');
  });

  it('se o gateway falha, o pedido é cancelado e o cliente vê o motivo', async () => {
    const loja = await montarLoja();
    await http()
      .post('/restaurantes/meu/recebimento')
      .set('Authorization', loja.dono)
      .send({ contaId: 'wallet-ja-existente' })
      .expect(201);
    const cliente = await entrar('27911113333', 'Cliente');
    gateway.criarCobranca = async () => {
      const { ErroGateway } = await import('../src/pagamentos/gateway.js');
      throw new ErroGateway('O pagamento está fora do ar agora. Tente de novo em instantes.');
    };
    const res = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send(pedidoPix(loja.lojaId, loja.itemId, { cpf: '52998224725' }))
      .expect(503);
    expect(res.body.message).toContain('fora do ar');
    const meus = await http().get('/pedidos').set('Authorization', cliente).expect(200);
    expect(meus.body[0].status).toBe('cancelado');
  });

  it('só o dono mexe na conta de recebimento', async () => {
    const loja = await montarLoja();
    const outro = await entrar('27922223333', 'Outro');
    await http().post('/restaurantes/meu/recebimento').set('Authorization', outro).send({ contaId: 'wallet-x1234' }).expect(404);
    await http().post('/restaurantes/meu/recebimento').set('Authorization', loja.dono).send({ contaId: 'wallet-x1234' }).expect(201);
    const fora = await http().delete('/restaurantes/meu/recebimento').set('Authorization', loja.dono).expect(200);
    expect(fora.body.ativo).toBe(false);
  });
});
