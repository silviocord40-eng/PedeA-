import { BadRequestException } from '@nestjs/common';
import { aplicarBrindes, type ItemDoCardapio, precificar } from './precificar.js';

const moqueca: ItemDoCardapio = {
  id: 'moqueca',
  nome: 'Moqueca',
  precoCentavos: 8990,
  disponivel: true,
  grupos: [
    {
      id: 'acomp',
      nome: 'Acompanhamento',
      minimo: 1,
      maximo: 1,
      adicionais: [
        { id: 'arroz', nome: 'Arroz', precoCentavos: 0 },
        { id: 'pirao', nome: 'Pirão', precoCentavos: 500 },
      ],
    },
    {
      id: 'extras',
      nome: 'Extras',
      minimo: 0,
      maximo: 2,
      adicionais: [
        { id: 'farofa', nome: 'Farofa', precoCentavos: 350 },
        { id: 'banana', nome: 'Banana', precoCentavos: 400 },
      ],
    },
  ],
};
const suco: ItemDoCardapio = { id: 'suco', nome: 'Suco', precoCentavos: 900, disponivel: false, grupos: [] };
const agua: ItemDoCardapio = { id: 'agua', nome: 'Água', precoCentavos: 400, disponivel: true, grupos: [] };
const cardapio = [moqueca, suco, agua];

describe('precificar', () => {
  it('soma preço base, adicionais e quantidade', () => {
    const r = precificar(
      [
        { itemId: 'moqueca', quantidade: 2, adicionais: ['pirao', 'farofa'] },
        { itemId: 'agua', quantidade: 3, adicionais: [] },
      ],
      cardapio,
    );
    expect(r.linhas[0]).toMatchObject({ precoUnitarioCentavos: 8990 + 500 + 350, adicionaisTexto: 'Pirão, Farofa' });
    expect(r.subtotalCentavos).toBe((8990 + 850) * 2 + 400 * 3);
  });

  it('exige o mínimo do grupo obrigatório', () => {
    expect(() => precificar([{ itemId: 'moqueca', quantidade: 1, adicionais: [] }], cardapio)).toThrow(
      'Acompanhamento: escolha 1',
    );
  });

  it('respeita o máximo do grupo', () => {
    expect(() =>
      precificar([{ itemId: 'moqueca', quantidade: 1, adicionais: ['arroz', 'pirao'] }], cardapio),
    ).toThrow(BadRequestException);
  });

  it('recusa adicional de outro item, item pausado, item inexistente e quantidade inválida', () => {
    expect(() => precificar([{ itemId: 'agua', quantidade: 1, adicionais: ['farofa'] }], cardapio)).toThrow(
      'Adicional inválido',
    );
    expect(() => precificar([{ itemId: 'suco', quantidade: 1, adicionais: [] }], cardapio)).toThrow('acabou');
    expect(() => precificar([{ itemId: 'x', quantidade: 1, adicionais: [] }], cardapio)).toThrow('não existe');
    expect(() => precificar([{ itemId: 'agua', quantidade: 0, adicionais: [] }], cardapio)).toThrow('Quantidade');
    expect(() => precificar([], cardapio)).toThrow('vazio');
  });
});

describe('aplicarBrindes (programa de fidelidade)', () => {
  const linha = (quantidade: number, preco = 8990) => ({
    itemId: 'moqueca',
    nome: 'Moqueca',
    precoUnitarioCentavos: preco,
    custoUnitarioCentavos: null,
    quantidade,
    adicionaisTexto: null,
    observacao: null,
  });

  it('sem brinde, nada muda', () => {
    const r = aplicarBrindes([linha(2)], [moqueca], new Map());
    expect(r).toMatchObject({ subtotalCentavos: 17980, brindes: 0 });
    expect(r.linhas).toEqual([{ ...linha(2), brinde: false }]);
  });

  it('separa a unidade grátis e cobra só os adicionais dela', () => {
    const r = aplicarBrindes([linha(3, 9490)], [moqueca], new Map([['moqueca', 1]]));
    expect(r.brindes).toBe(1);
    expect(r.linhas).toEqual([
      { ...linha(2, 9490), brinde: false },
      { ...linha(1, 500), brinde: true },
    ]);
    expect(r.subtotalCentavos).toBe(2 * 9490 + 500);
  });

  it('usa no máximo os brindes que o cliente tem, entre várias linhas', () => {
    const r = aplicarBrindes([linha(1), linha(1)], [moqueca], new Map([['moqueca', 1]]));
    expect(r.linhas.map((l) => l.brinde)).toEqual([true, false]);
    expect(r.subtotalCentavos).toBe(8990);
  });
});
