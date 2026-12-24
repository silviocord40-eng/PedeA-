import { describe, expect, it } from 'vitest';
import {
  codigoEntregaConfere,
  exigeEstorno,
  gerarCodigoEntrega,
  pagaNaEntrega,
  podeTransicionar,
  proximosStatus,
  statusFinal,
  statusInicial,
  transicionar,
  TransicaoInvalidaError,
} from './pedido.js';

describe('pedido de delivery', () => {
  it('nasce aguardando pagamento', () => {
    expect(statusInicial('delivery')).toBe('aguardando_pagamento');
  });

  it('percorre o caminho feliz até a entrega', () => {
    let s = statusInicial('delivery');
    s = transicionar('delivery', s, 'pago', 'sistema');
    s = transicionar('delivery', s, 'aceito', 'sistema');
    s = transicionar('delivery', s, 'em_preparo', 'restaurante');
    s = transicionar('delivery', s, 'pronto', 'restaurante');
    s = transicionar('delivery', s, 'em_rota', 'entregador');
    s = transicionar('delivery', s, 'entregue', 'entregador');
    expect(s).toBe('entregue');
    expect(statusFinal(s)).toBe(true);
  });

  it('só o sistema (webhook do gateway) confirma o pagamento', () => {
    expect(podeTransicionar('delivery', 'aguardando_pagamento', 'pago', 'cliente')).toBe(false);
    expect(podeTransicionar('delivery', 'aguardando_pagamento', 'pago', 'sistema')).toBe(true);
  });

  it('o restaurante não vê o pedido antes do pagamento', () => {
    expect(proximosStatus('delivery', 'aguardando_pagamento', 'restaurante')).toEqual([]);
  });

  it('o restaurante pode aceitar ou recusar um pedido pago', () => {
    expect(proximosStatus('delivery', 'pago', 'restaurante')).toEqual(['aceito', 'recusado', 'cancelado']);
  });

  it('o sistema manda todo pedido direto para a cozinha', () => {
    expect(podeTransicionar('delivery', 'pago', 'aceito', 'sistema')).toBe(true);
    expect(podeTransicionar('retirada', 'pago', 'aceito', 'sistema')).toBe(true);
    // Pagamento na entrega e mesa também vão direto, sem o restaurante aceitar.
    expect(podeTransicionar('delivery', 'recebido', 'aceito', 'sistema')).toBe(true);
    expect(podeTransicionar('mesa', 'recebido', 'aceito', 'sistema')).toBe(true);
  });

  it('o restaurante pode cancelar o pedido aceito ou em preparo, com estorno', () => {
    expect(proximosStatus('delivery', 'aceito', 'restaurante')).toContain('cancelado');
    expect(proximosStatus('delivery', 'em_preparo', 'restaurante')).toContain('cancelado');
    expect(exigeEstorno('delivery', 'aceito', 'cancelado')).toBe(true);
  });

  it('o entregador não pode marcar como entregue sem estar em rota', () => {
    expect(() => transicionar('delivery', 'pronto', 'entregue', 'entregador')).toThrow(TransicaoInvalidaError);
  });

  it('exige estorno quando um pedido pago é recusado ou cancelado', () => {
    expect(exigeEstorno('delivery', 'pago', 'recusado')).toBe(true);
    expect(exigeEstorno('delivery', 'em_preparo', 'cancelado')).toBe(true);
    expect(exigeEstorno('delivery', 'aguardando_pagamento', 'cancelado')).toBe(false);
  });
});

describe('pedido na mesa', () => {
  it('nasce recebido, sem etapa de pagamento', () => {
    expect(statusInicial('mesa')).toBe('recebido');
  });

  it('termina servido, sem entregador', () => {
    let s = statusInicial('mesa');
    s = transicionar('mesa', s, 'aceito', 'restaurante');
    s = transicionar('mesa', s, 'em_preparo', 'restaurante');
    s = transicionar('mesa', s, 'pronto', 'restaurante');
    s = transicionar('mesa', s, 'servido', 'restaurante');
    expect(s).toBe('servido');
    expect(podeTransicionar('mesa', 'pronto', 'em_rota', 'entregador')).toBe(false);
  });

  it('nunca exige estorno, porque o pagamento é fora do app', () => {
    expect(exigeEstorno('mesa', 'aceito', 'cancelado')).toBe(false);
  });
});

describe('código de entrega', () => {
  it('tem sempre 4 dígitos', () => {
    expect(gerarCodigoEntrega(() => 0)).toBe('0000');
    expect(gerarCodigoEntrega(() => 0.0421)).toBe('0421');
    expect(gerarCodigoEntrega(() => 0.99999)).toBe('9999');
  });

  it('confere ignorando espaços', () => {
    expect(codigoEntregaConfere('0421', ' 0421 ')).toBe(true);
    expect(codigoEntregaConfere('0421', '0422')).toBe(false);
  });
});

describe('retirada na loja', () => {
  it('segue como o delivery até pronto e o restaurante marca como entregue (retirado)', () => {
    let s = statusInicial('retirada');
    expect(s).toBe('aguardando_pagamento');
    s = transicionar('retirada', s, 'pago', 'sistema');
    s = transicionar('retirada', s, 'aceito', 'restaurante');
    s = transicionar('retirada', s, 'em_preparo', 'restaurante');
    s = transicionar('retirada', s, 'pronto', 'restaurante');
    expect(podeTransicionar('retirada', s, 'em_rota', 'restaurante')).toBe(false);
    expect(transicionar('retirada', s, 'entregue', 'restaurante')).toBe('entregue');
    expect(exigeEstorno('retirada', 'pago', 'recusado')).toBe(true);
  });
});

describe('pagamento na entrega (dinheiro e débito)', () => {
  it('o pedido nasce recebido, sem esperar pagamento', () => {
    expect(statusInicial('delivery', 'dinheiro')).toBe('recebido');
    expect(statusInicial('retirada', 'debito')).toBe('recebido');
    expect(statusInicial('delivery', 'pix')).toBe('aguardando_pagamento');
    expect(statusInicial('delivery', 'cartao')).toBe('aguardando_pagamento');
  });

  it('o restaurante aceita ou recusa, e o cliente pode cancelar antes de aceito', () => {
    expect(proximosStatus('delivery', 'recebido', 'restaurante')).toEqual(['aceito', 'recusado', 'cancelado']);
    expect(proximosStatus('delivery', 'recebido', 'cliente')).toEqual(['cancelado']);
    expect(proximosStatus('retirada', 'recebido', 'restaurante')).toEqual(['aceito', 'recusado', 'cancelado']);
  });

  it('balcão: vai para a cozinha, termina entregue e nunca pede estorno', () => {
    expect(statusInicial('balcao')).toBe('recebido');
    expect(proximosStatus('balcao', 'pronto', 'restaurante')).toEqual(['entregue']);
    expect(exigeEstorno('balcao', 'aceito', 'cancelado')).toBe(false);
  });

  it('pagaNaEntrega', () => {
    expect(pagaNaEntrega('dinheiro')).toBe(true);
    expect(pagaNaEntrega('debito')).toBe(true);
    expect(pagaNaEntrega('pix_entrega')).toBe(true);
    expect(pagaNaEntrega('credito_entrega')).toBe(true);
    expect(pagaNaEntrega('cartao')).toBe(false);
    expect(pagaNaEntrega('pix')).toBe(false);
    expect(pagaNaEntrega(null)).toBe(false);
  });
});
