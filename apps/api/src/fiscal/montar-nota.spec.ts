import { type EntradaDaNota, montarNota, separarEndereco, type VendaDaNota } from './montar-nota.js';

const venda = (v: Partial<VendaDaNota> = {}): VendaDaNota => ({
  forma: 'dinheiro',
  modo: 'balcao',
  formaPagamento: null,
  taxaEntregaCentavos: 0,
  nomeCliente: null,
  cpfNota: null,
  enderecoEntrega: null,
  itens: [{ itemId: 'a', nome: 'X-Burguer', quantidade: 2, precoUnitarioCentavos: 2590, codigos: null }],
  ...v,
});
const montar = (e: Partial<EntradaDaNota> = {}) =>
  montarNota({
    loja: { nome: 'Guloso', cnpj: '11222333000181', cidade: 'Vila Velha', uf: 'ES' },
    padrao: { ncm: '21069090', cfop: '5102', csosn: '102', cest: null, origem: '0' },
    vendas: [venda()],
    dados: {},
    homologacao: false,
    agora: new Date('2026-12-26T02:30:00Z'),
    ...e,
  }) as { nota: Record<string, any>; falta: string };

describe('montar a nota', () => {
  it('venda no balcão: valores em reais, hora de Brasília e sem dados do cliente', () => {
    const { nota } = montar();
    expect(nota).toMatchObject({
      cnpj_emitente: '11222333000181',
      data_emissao: '2026-12-25T23:30:00-03:00',
      presenca_comprador: '1',
      modalidade_frete: '9',
      formas_pagamento: [{ forma_pagamento: '01', valor_pagamento: 51.8 }],
    });
    expect(nota.items).toHaveLength(1);
    expect(nota.items[0]).toMatchObject({
      descricao: 'X-Burguer',
      codigo_ncm: '21069090',
      valor_unitario_comercial: 25.9,
      valor_bruto: 51.8,
      icms_situacao_tributaria: '102',
    });
    expect(nota).not.toHaveProperty('cpf_destinatario');
  });

  it('entrega: CPF, endereço e taxa rateada entre os produtos', () => {
    const entrega = venda({
      modo: 'delivery',
      forma: null,
      formaPagamento: 'pix',
      taxaEntregaCentavos: 700,
      nomeCliente: 'Maria da Silva',
      cpfNota: '52998224725',
      enderecoEntrega: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300',
      itens: [
        { itemId: 'a', nome: 'Pizza', quantidade: 1, precoUnitarioCentavos: 5000, codigos: null },
        { itemId: 'b', nome: 'Brinde', quantidade: 1, precoUnitarioCentavos: 0, codigos: null },
        { itemId: 'c', nome: 'Suco', quantidade: 3, precoUnitarioCentavos: 700, codigos: { ncm: '20098990' } },
      ],
    });
    const { nota } = montar({ vendas: [entrega] });
    expect(nota).toMatchObject({
      presenca_comprador: '4',
      cpf_destinatario: '52998224725',
      nome_destinatario: 'Maria da Silva',
      logradouro_destinatario: 'R. Sete de Setembro',
      numero_destinatario: '100',
      bairro_destinatario: 'Centro',
      municipio_destinatario: 'Vila Velha',
      cep_destinatario: '29100300',
      formas_pagamento: [{ forma_pagamento: '17', valor_pagamento: 78 }],
    });
    expect(nota.items.map((i: any) => i.descricao)).toEqual(['Pizza', 'Suco']);
    const soma = nota.items.reduce((t: number, i: any) => t + Math.round((i.valor_bruto + i.valor_frete) * 100), 0);
    expect(soma).toBe(7800);
  });

  it('diz o que falta em vez de inventar', () => {
    const entrega = venda({ modo: 'delivery', enderecoEntrega: 'Rua Sete, 10, Vila Velha - ES' });
    expect(montar({ vendas: [entrega] }).falta).toContain('Falta: CPF, bairro, cidade, estado');
    const dados = { cpf: '52998224725', bairro: 'Centro', cidade: 'Vila Velha', uf: 'ES' };
    expect(montar({ vendas: [entrega], dados }).nota).toMatchObject({ logradouro_destinatario: 'Rua Sete' });
    const semNcm = { ncm: null, cfop: '5102', csosn: '102', cest: null, origem: '0' };
    expect(montar({ padrao: semNcm }).falta).toContain('Falta NCM em "X-Burguer"');
    expect(montar({ vendas: [venda({ forma: null })] }).falta).toContain('como o cliente pagou');
  });

  it('em teste, usa os textos que a Sefaz exige', () => {
    expect(montar({ homologacao: true }).nota.items[0].descricao).toContain('SEM VALOR FISCAL');
  });
});

describe('separar o endereço', () => {
  it('só devolve o que tem certeza', () => {
    expect(separarEndereco('Av. Champagnat, 1200 - Praia da Costa, Vila Velha - ES, 29101-390')).toEqual({
      logradouro: 'Av. Champagnat',
      numero: '1200',
      bairro: 'Praia da Costa',
      cidade: 'Vila Velha',
      uf: 'ES',
      cep: '29101390',
    });
    expect(separarEndereco('Rua Sete, 10, Vila Velha - ES')).toEqual({ logradouro: 'Rua Sete', numero: '10' });
    expect(separarEndereco('perto da praça')).toEqual({});
  });
});
