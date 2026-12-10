import { describe, expect, it } from 'vitest';
import { areasDoCargo, permissoesCompletas } from './acesso.js';

describe('acessos por função', () => {
  it('usa o padrão quando o dono não escolheu', () => {
    expect(areasDoCargo('garcom')).toEqual(['pedidos', 'mesas']);
    expect(areasDoCargo('gerente')).toContain('relatorios');
    expect(areasDoCargo('caixa')).toContain('caixa');
    expect(areasDoCargo('entregador')).toEqual(['pedidos', 'entregadores', 'entregas']);
  });

  it('a escolha do dono vale por cima do padrão, na ordem das áreas', () => {
    expect(areasDoCargo('garcom', { garcom: ['cardapio', 'pedidos'] })).toEqual(['pedidos', 'cardapio']);
    expect(areasDoCargo('garcom', { garcom: [] })).toEqual([]);
    expect(permissoesCompletas({ caixa: ['pedidos'] }).caixa).toEqual(['pedidos']);
  });
});
