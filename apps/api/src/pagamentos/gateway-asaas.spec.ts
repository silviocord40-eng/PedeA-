import { GatewayAsaas, hojeEmBrasilia } from './gateway-asaas.js';
import { ErroGateway, type NovaCobranca } from './gateway.js';

function fetchFalso(respostas: Record<string, unknown>, status = 200) {
  const chamadas: { url: string; metodo: string; corpo: unknown; chave: string }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    chamadas.push({
      url: u,
      metodo: init?.method ?? 'GET',
      corpo: init?.body ? JSON.parse(String(init.body)) : undefined,
      chave: (init?.headers as Record<string, string> | undefined)?.access_token ?? '',
    });
    const caminho = Object.keys(respostas).find((c) => u.endsWith(c));
    return new Response(JSON.stringify(caminho ? respostas[caminho] : {}), { status });
  });
  return { fn: fn as unknown as typeof fetch, chamadas };
}

const cobranca: NovaCobranca = {
  pedidoId: 'pedido-1',
  valorCentavos: 9490,
  forma: 'pix',
  descricao: 'Pedido PedeAí em Moqueca da Praia',
  contaRecebedorId: 'wallet-loja',
  pagador: { usuarioId: 'u1', nome: 'Maria', telefone: '+5527911112222', cpf: '52998224725', gatewayClienteId: null },
};

describe('GatewayAsaas', () => {
  const config = { apiKey: 'chave', ambiente: 'sandbox' as const, webhookToken: 't' };

  it('cria o cliente, a cobrança Pix com split de 100% para o restaurante e busca o copia e cola', async () => {
    const { fn, chamadas } = fetchFalso({
      '/customers': { id: 'cus_1' },
      '/payments': { id: 'pay_1', invoiceUrl: 'https://sandbox.asaas.com/i/pay_1' },
      '/payments/pay_1/pixQrCode': { payload: '00020126PIX' },
    });
    const criada = await new GatewayAsaas(config, fn).criarCobranca(cobranca);

    expect(criada).toEqual({
      gatewayId: 'pay_1',
      pixCopiaECola: '00020126PIX',
      urlPagamento: 'https://sandbox.asaas.com/i/pay_1',
      gatewayClienteId: 'cus_1',
    });
    expect(chamadas.map((c) => `${c.metodo} ${c.url}`)).toEqual([
      'POST https://api-sandbox.asaas.com/v3/customers',
      'POST https://api-sandbox.asaas.com/v3/payments',
      'GET https://api-sandbox.asaas.com/v3/payments/pay_1/pixQrCode',
    ]);
    expect(chamadas[0].corpo).toMatchObject({ name: 'Maria', cpfCnpj: '52998224725', mobilePhone: '27911112222' });
    expect(chamadas[1].corpo).toMatchObject({
      customer: 'cus_1',
      billingType: 'PIX',
      value: 94.9,
      externalReference: 'pedido-1',
      split: [{ walletId: 'wallet-loja', percentualValue: 100 }],
    });
    expect(chamadas.every((c) => c.chave === 'chave')).toBe(true);
  });

  it('cartão reaproveita o cliente e não busca Pix', async () => {
    const { fn, chamadas } = fetchFalso({ '/payments': { id: 'pay_2', invoiceUrl: 'https://asaas.com/i/pay_2' } });
    const gateway = new GatewayAsaas({ ...config, ambiente: 'producao' }, fn);
    const criada = await gateway.criarCobranca({
      ...cobranca,
      forma: 'cartao',
      pagador: { ...cobranca.pagador, gatewayClienteId: 'cus_9' },
    });
    expect(criada).toMatchObject({ gatewayId: 'pay_2', urlPagamento: 'https://asaas.com/i/pay_2' });
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toBe('https://api.asaas.com/v3/payments');
    expect(chamadas[0].corpo).toMatchObject({ customer: 'cus_9', billingType: 'CREDIT_CARD' });
  });

  it('estorna o valor do pedido', async () => {
    const { fn, chamadas } = fetchFalso({});
    await new GatewayAsaas(config, fn).estornar('pay_1', 1250);
    expect(chamadas[0]).toMatchObject({
      metodo: 'POST',
      url: 'https://api-sandbox.asaas.com/v3/payments/pay_1/refund',
      corpo: { value: 12.5 },
    });
  });

  it('abre a subconta do restaurante e devolve o walletId', async () => {
    const { fn, chamadas } = fetchFalso({ '/accounts': { id: 'acc', walletId: 'wallet-nova', apiKey: 'x' } });
    const conta = await new GatewayAsaas(config, fn).criarContaRecebedor({
      nome: 'Moqueca da Praia',
      email: 'f@moqueca.com.br',
      cpfCnpj: '11222333000181',
      celular: '+5527998887766',
      faturamentoMensalCentavos: 3_000_000,
      cep: '29101010',
      endereco: 'Av. Antônio Gil Veloso',
      numero: '100',
      complemento: null,
      bairro: 'Praia da Costa',
      nascimento: null,
      tipoEmpresa: 'LIMITED',
    });
    expect(conta).toEqual({ contaId: 'wallet-nova' });
    expect(chamadas[0].corpo).toMatchObject({
      cpfCnpj: '11222333000181',
      incomeValue: 30000,
      postalCode: '29101010',
      companyType: 'LIMITED',
      mobilePhone: '27998887766',
    });
    expect(chamadas[0].corpo).not.toHaveProperty('birthDate');
  });

  it('erro do Asaas vira ErroGateway com a descrição', async () => {
    const { fn } = fetchFalso({ '/customers': { errors: [{ code: 'invalid_cpfCnpj', description: 'CPF inválido.' }] } }, 400);
    await expect(new GatewayAsaas(config, fn).criarCobranca(cobranca)).rejects.toThrow(new ErroGateway('CPF inválido.'));
  });

  it('sem conta do restaurante ou sem CPF, nem chama o Asaas', async () => {
    const { fn, chamadas } = fetchFalso({});
    const gateway = new GatewayAsaas(config, fn);
    await expect(gateway.criarCobranca({ ...cobranca, contaRecebedorId: null })).rejects.toBeInstanceOf(ErroGateway);
    await expect(
      gateway.criarCobranca({ ...cobranca, pagador: { ...cobranca.pagador, cpf: null } }),
    ).rejects.toBeInstanceOf(ErroGateway);
    expect(chamadas).toHaveLength(0);
  });

  it('vencimento é o dia de hoje em Brasília', () => {
    // 01h UTC do dia 11 ainda é dia 10 em Brasília.
    expect(hojeEmBrasilia(new Date('2026-12-11T01:00:00Z'))).toBe('2026-12-10');
  });
});
