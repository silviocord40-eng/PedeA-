import { describe, expect, it } from 'vitest';
import { areasDoCargo, areasDoProfissional, permissoesCompletas } from './acesso.js';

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

describe('funções criadas pelo dono', () => {
  const funcoes = [{ id: 'f1', nome: 'Barman', areas: ['caixa', 'pedidos'] as ('caixa' | 'pedidos')[] }];
  it('usa os acessos da função criada, na ordem das áreas', () => {
    expect(areasDoProfissional('outro', 'f1', null, funcoes)).toEqual(['pedidos', 'caixa']);
  });
  it('sem a função criada, volta para a função padrão', () => {
    expect(areasDoProfissional('outro', 'sumiu', null, funcoes)).toEqual(['pedidos']);
    expect(areasDoProfissional('garcom', null, { garcom: ['cardapio'] }, funcoes)).toEqual(['cardapio']);
  });
});

describe('painel da cozinha', () => {
  it('cozinheiro e auxiliar de cozinha têm a cozinha por padrão, sem perder os pedidos', () => {
    expect(areasDoCargo('cozinheiro')).toEqual(['pedidos', 'cozinha']);
    expect(areasDoCargo('auxiliar_cozinha')).toEqual(['pedidos', 'cozinha']);
    expect(areasDoCargo('gerente')).toContain('cozinha');
    expect(areasDoCargo('garcom')).not.toContain('cozinha');
  });
});
