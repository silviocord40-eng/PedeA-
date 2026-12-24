import { AsaasAntigo } from './gateway-asaas.js';
import { ErroGateway } from './gateway.js';

describe('AsaasAntigo', () => {
  const config = { apiKey: 'chave', ambiente: 'producao' as const, webhookToken: 't' };

  it('estorna o valor do pedido', async () => {
    const http = vi.fn(async (_url: string, _init?: RequestInit) => new Response('{}'));
    await new AsaasAntigo(config, http as unknown as typeof fetch).estornar('pay_1', 1250);
    expect(http.mock.calls[0][0]).toBe('https://api.asaas.com/v3/payments/pay_1/refund');
    expect(JSON.parse(http.mock.calls[0][1]?.body as string)).toMatchObject({ value: 12.5 });
  });

  it('recusa do Asaas vira ErroGateway com a descrição', async () => {
    const http = async () => new Response(JSON.stringify({ errors: [{ description: 'Saldo insuficiente.' }] }), { status: 400 });
    await expect(new AsaasAntigo(config, http as typeof fetch).estornar('pay_1', 1250)).rejects.toThrow(
      new ErroGateway('O Asaas não devolveu: Saldo insuficiente.'),
    );
  });
});
