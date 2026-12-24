import { lerConfig } from './config.js';

describe('ADMIN_TELEFONES', () => {
  it('aceita o celular em vários formatos e ignora o que não é celular', () => {
    const c = lerConfig({
      DATABASE_URL: 'pglite:memoria',
      JWT_SECRET: 'x'.repeat(40),
      ADMIN_TELEFONES: '+5527999990000, 27988887777; (27) 97777-6666, 123',
    });
    expect(c.adminTelefones).toEqual(['+5527999990000', '+5527988887777', '+5527977776666']);
  });
});

describe('GATEWAY_PAGAMENTO', () => {
  const base = { DATABASE_URL: 'pglite:memoria', JWT_SECRET: 'x'.repeat(40) };

  it('sem configurar, os pagamentos são simulados', () => {
    expect(lerConfig(base).gatewayPagamento).toBe('simulado');
  });

  it('com as chaves do Mercado Pago, cobra de verdade', () => {
    const chaves = { MERCADO_PAGO_CLIENT_ID: '123', MERCADO_PAGO_CLIENT_SECRET: 'segredo' };
    const c = lerConfig({ ...base, ...chaves });
    expect(c.gatewayPagamento).toBe('mercado_pago');
    expect(c.mercadoPago).toEqual({ clientId: '123', clientSecret: 'segredo', teste: false });
    expect(lerConfig({ ...base, ...chaves, GATEWAY_PAGAMENTO: 'simulado' }).gatewayPagamento).toBe('simulado');
    expect(() => lerConfig({ ...base, GATEWAY_PAGAMENTO: 'mercado_pago' })).toThrow(/MERCADO_PAGO_CLIENT_ID/);
  });

  it('quem usava o Asaas não cai na simulação enquanto faltam as chaves novas', () => {
    const c = lerConfig({
      ...base,
      GATEWAY_PAGAMENTO: 'asaas',
      ASAAS_API_KEY: 'chave',
      ASAAS_WEBHOOK_TOKEN: 't'.repeat(32),
      ASAAS_AMBIENTE: 'producao',
    });
    expect(c.gatewayPagamento).toBe('mercado_pago');
    expect(c.mercadoPago).toBeUndefined();
    expect(c.asaas).toEqual({ apiKey: 'chave', ambiente: 'producao', webhookToken: 't'.repeat(32) });
  });

  it('recusa gateway desconhecido', () => {
    expect(() => lerConfig({ ...base, GATEWAY_PAGAMENTO: 'outro' })).toThrow(/não existe/);
  });
});
