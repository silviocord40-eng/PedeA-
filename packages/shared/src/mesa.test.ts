import { describe, expect, it } from 'vitest';
import { situacaoDaMesa } from './mesa.js';

describe('situação da mesa', () => {
  it('sem conta aberta, a mesa está livre', () => {
    expect(situacaoDaMesa(null)).toBe('livre');
  });

  it('com pedido ainda não servido, está em andamento', () => {
    expect(
      situacaoDaMesa({ fechamentoPedidoEm: null, pedidos: [{ status: 'servido' }, { status: 'em_preparo' }] }),
    ).toBe('em_andamento');
  });

  it('com tudo servido (ou cancelado), está ocupada', () => {
    expect(situacaoDaMesa({ fechamentoPedidoEm: null, pedidos: [{ status: 'servido' }, { status: 'cancelado' }] })).toBe(
      'ocupada',
    );
  });

  it('o pedido de fechamento vale mais que o resto', () => {
    expect(situacaoDaMesa({ fechamentoPedidoEm: new Date(), pedidos: [{ status: 'pronto' }] })).toBe('pediu_conta');
  });
});
