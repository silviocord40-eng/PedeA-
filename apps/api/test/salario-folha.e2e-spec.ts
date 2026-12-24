import { eq } from 'drizzle-orm';
import { mesAnterior, mesAtual } from '../src/comum/meses.js';
import { DB } from '../src/db/db.js';
import { despesas } from '../src/db/schema.js';
import { type Api, subirApi } from './apoio.js';

describe('salário do profissional nas despesas', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  it('entra sozinho na folha, muda deste mês em diante e só o dono vê o de cada um', async () => {
    const { http, app, montarLoja } = api;
    const loja = await montarLoja();
    const mes = mesAtual();
    const passado = mesAnterior(mes);
    const doMes = async (quem = loja.dono, qual = mes) =>
      (await http().get(`/restaurantes/meu/despesas?mes=${qual}`).set('Authorization', quem).expect(200)).body;
    const editar = (id: string, corpo: object) =>
      http().patch(`/restaurantes/meu/funcionarios/${id}`).set('Authorization', loja.dono).send(corpo).expect(200);

    const ana = await loja.contratar('Ana', 'garcom', '27911110071', { salarioCentavos: 200000 });
    const beto = await loja.contratar('Beto', 'caixa', '27911110072', { salarioCentavos: 250000 });
    let folha = await doMes();
    expect(folha.totalCentavos).toBe(450000);
    const daAna = folha.despesas.find((d: { descricao: string }) => d.descricao === 'Salário de Ana');
    expect(daAna).toMatchObject({ categoria: 'folha', tipo: 'fixa', valorCentavos: 200000, salario: true });

    // Só muda em Profissionais.
    await http().patch(`/restaurantes/meu/despesas/${daAna.id}`).set('Authorization', loja.dono).send({ valorCentavos: 1 }).expect(409);
    await http().delete(`/restaurantes/meu/despesas/${daAna.id}`).set('Authorization', loja.dono).expect(409);

    // O caixa vê os relatórios, mas não quanto cada um ganha.
    folha = await doMes(beto.token);
    expect(folha.despesas).toMatchObject([{ descricao: 'Salários da equipe', valorCentavos: 450000 }]);
    const equipe = await http().get('/restaurantes/meu/funcionarios').set('Authorization', beto.token).expect(200);
    expect(equipe.body[0]).not.toHaveProperty('salarioCentavos');

    // Corrigir no mesmo mês troca o valor, sem duplicar.
    await editar(ana.id, { salarioCentavos: 210000 });
    expect((await doMes()).totalCentavos).toBe(460000);

    // Aumento num mês seguinte: o passado fica como estava.
    await app.get(DB).update(despesas).set({ data: `${passado}-01` }).where(eq(despesas.funcionarioId, ana.id));
    await editar(ana.id, { salarioCentavos: 220000 });
    expect((await doMes(loja.dono, passado)).totalCentavos).toBe(210000);
    expect((await doMes()).totalCentavos).toBe(470000);

    // Mudar outra coisa no cadastro não mexe na folha.
    await editar(ana.id, { endereco: 'Rua B, 2' });
    expect((await doMes()).despesas).toHaveLength(2);

    // Removido: este mês ainda conta, o próximo não. Salário apagado no mês em que entrou é correção.
    await http().delete(`/restaurantes/meu/funcionarios/${ana.id}`).set('Authorization', loja.dono).expect(204);
    await editar(beto.id, { salarioCentavos: null });
    expect((await doMes()).totalCentavos).toBe(220000);
    expect((await doMes(loja.dono, '2099-01')).totalCentavos).toBe(0);
  });
});
