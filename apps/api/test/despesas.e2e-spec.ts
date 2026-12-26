import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EnviadorSms } from '../src/auth/enviador-sms.js';

class SmsDeTeste extends EnviadorSms {
  ultimo = new Map<string, string>();
  async enviar(telefone: string, mensagem: string) {
    this.ultimo.set(telefone, mensagem.match(/\d{6}/)?.[0] ?? '');
  }
}

describe('despesas e lucro líquido nos relatórios', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  async function entrar(celular: string, nome: string): Promise<string> {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    const res = await http()
      .post('/auth/entrar')
      .send({ telefone: celular, codigo: sms.ultimo.get(`+55${celular}`), nome })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  it('lança despesas fixas e avulsas e calcula o lucro líquido do período', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550061', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso', cnpj: '11.222.333/0001-81', telefone: '27955550061', endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'X-Burguer', precoCentavos: 10000, custoCentavos: 4000 })
      .expect(201);
    const cliente = await entrar('27966660061', 'Cliente');
    await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 3 }],
        formaPagamento: 'dinheiro',
        endereco: 'Rua B, 2',
      })
      .expect(201);

    const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const mes = hoje.slice(0, 7);
    const [ano, m] = mes.split('-').map(Number);
    const ultimoDia = new Date(Date.UTC(ano!, m!, 0)).getUTCDate();
    const d = (corpo: object) => http().post('/restaurantes/meu/despesas').set('Authorization', dono).send(corpo);

    const aluguel = await d({
      descricao: 'Aluguel',
      categoria: 'aluguel',
      valorCentavos: 9300,
      tipo: 'fixa',
      data: mes,
    }).expect(201);
    expect(aluguel.body).toMatchObject({ data: `${mes}-01`, fimMes: null });
    await d({ descricao: 'Conta de luz', categoria: 'luz', valorCentavos: 4000, tipo: 'avulsa', data: hoje }).expect(
      201,
    );
    // Fixa que começa no mês que vem não entra neste mês.
    const [proxAno, proxMes] = m === 12 ? [ano! + 1, 1] : [ano!, m! + 1];
    const mesQueVem = `${proxAno}-${String(proxMes).padStart(2, '0')}`;
    await d({
      descricao: 'Internet',
      categoria: 'internet',
      valorCentavos: 1000,
      tipo: 'fixa',
      data: mesQueVem,
    }).expect(201);

    // Validações
    await d({ descricao: 'X', categoria: 'viagem', valorCentavos: 100, tipo: 'avulsa', data: hoje }).expect(400);
    await d({ descricao: 'X', categoria: 'outros', valorCentavos: 0, tipo: 'avulsa', data: hoje }).expect(400);
    await d({ descricao: 'X', categoria: 'outros', valorCentavos: 100, tipo: 'avulsa', data: mes }).expect(400);
    await d({
      descricao: 'X',
      categoria: 'outros',
      valorCentavos: 100,
      tipo: 'fixa',
      data: mes,
      fimMes: '2000-01',
    }).expect(400);

    const doMes = await http().get(`/restaurantes/meu/despesas?mes=${mes}`).set('Authorization', dono).expect(200);
    expect(doMes.body.totalCentavos).toBe(13300);
    expect(doMes.body.despesas.map((x: { descricao: string }) => x.descricao)).toEqual(['Aluguel', 'Conta de luz']);

    const metricas = (de: string, ate: string, modo = '') =>
      http()
        .get(`/restaurantes/meu/metricas?de=${de}&ate=${ate}${modo ? `&modo=${modo}` : ''}`)
        .set('Authorization', dono)
        .expect(200);
    const mesInteiro = (await metricas(`${mes}-01`, `${mes}-${ultimoDia}`)).body.resultado;
    // Faturamento 300, custo 120, despesas 93 + 40 = 133 → lucro líquido 47.
    expect(mesInteiro).toMatchObject({
      faturamentoCentavos: 30000,
      custoProdutosCentavos: 12000,
      comissoesCentavos: 0,
      lucroBrutoCentavos: 18000,
      despesasCentavos: 13300,
      despesasPorCategoria: [
        { categoria: 'aluguel', valorCentavos: 9300 },
        { categoria: 'luz', valorCentavos: 4000 },
      ],
      despesasDetalhadas: [
        { rotulo: 'Aluguel', categoria: 'aluguel', tipo: 'fixa', valorCentavos: 9300 },
        { rotulo: null, categoria: 'luz', tipo: 'avulsa', valorCentavos: 4000 },
      ],
      lucroLiquidoCentavos: 4700,
      margemLiquidaPercentual: 15.7,
      itensSemCusto: 0,
    });

    // Duas fixas na mesma categoria saem em linhas separadas, pela descrição.
    const folha = await d({
      descricao: 'Folha de pagamento',
      categoria: 'aluguel',
      valorCentavos: 8000,
      tipo: 'fixa',
      data: mes,
    }).expect(201);
    const separadas = (await metricas(`${mes}-01`, `${mes}-${ultimoDia}`)).body.resultado.despesasDetalhadas;
    expect(separadas.map((l: { rotulo: string | null; valorCentavos: number }) => [l.rotulo, l.valorCentavos])).toEqual([
      ['Aluguel', 9300],
      ['Folha de pagamento', 8000],
      [null, 4000],
    ]);
    await http().delete(`/restaurantes/meu/despesas/${folha.body.id}`).set('Authorization', dono).expect(204);

    // Um dia só: a fixa entra com o valor total do mês, não proporcional aos dias.
    const umDia = (await metricas(hoje, hoje)).body.resultado;
    expect(umDia.despesasPorCategoria.find((c: { categoria: string }) => c.categoria === 'aluguel').valorCentavos).toBe(
      9300,
    );
    // Filtrando por tipo de pedido não há resultado (as despesas são do restaurante todo).
    expect((await metricas(hoje, hoje, 'delivery')).body.resultado).toBeNull();

    // Encerrar a fixa no mês passado tira ela deste mês; excluir apaga.
    const [antAno, antMes] = m === 1 ? [ano! - 1, 12] : [ano!, m! - 1];
    const mesPassado = `${antAno}-${String(antMes).padStart(2, '0')}`;
    await http()
      .patch(`/restaurantes/meu/despesas/${aluguel.body.id}`)
      .set('Authorization', dono)
      .send({ data: mesPassado, fimMes: mesPassado })
      .expect(200);
    expect((await metricas(`${mes}-01`, `${mes}-${ultimoDia}`)).body.resultado.despesasCentavos).toBe(4000);
    await http().delete(`/restaurantes/meu/despesas/${aluguel.body.id}`).set('Authorization', dono).expect(204);
    await http().delete(`/restaurantes/meu/despesas/${aluguel.body.id}`).set('Authorization', dono).expect(404);

    // O cliente não acessa as despesas.
    await http().get('/restaurantes/meu/despesas').set('Authorization', cliente).expect(404);
  });

  it('cadastra fornecedores e liga a despesa ao fornecedor com o número da NF', async () => {
    const dono = await entrar('27955550062', 'Dono');
    await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso', cnpj: '11.222.333/0001-81', telefone: '27955550062', endereco: 'Rua A, 1' })
      .expect(201);
    const f = (corpo: object) => http().post('/restaurantes/meu/fornecedores').set('Authorization', dono).send(corpo);
    const sol = await f({ nome: 'Distribuidora Sol', cnpj: '11444777000161', telefone: '(27) 3333-4444' }).expect(201);
    expect(sol.body).toMatchObject({
      nome: 'Distribuidora Sol',
      cnpj: '11.444.777/0001-61',
      telefone: '+552733334444',
    });
    await f({ nome: 'Outro', cnpj: '11.444.777/0001-61' }).expect(409); // CNPJ repetido
    await f({ nome: 'Errado', cnpj: '11.444.777/0001-00' }).expect(400);
    await f({ nome: 'Sem tel', cnpj: '11.222.333/0001-81', telefone: '123' }).expect(400);
    const carnes = await f({ nome: 'Açougue Boi Bom', cnpj: '11.222.333/0001-81' }).expect(201);
    const lista = await http().get('/restaurantes/meu/fornecedores').set('Authorization', dono).expect(200);
    expect(lista.body.map((x: { nome: string }) => x.nome)).toEqual(['Açougue Boi Bom', 'Distribuidora Sol']);

    const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
    const d = (corpo: object) => http().post('/restaurantes/meu/despesas').set('Authorization', dono).send(corpo);
    const compra = await d({
      descricao: 'Carne da semana',
      categoria: 'fornecedores',
      valorCentavos: 125050,
      tipo: 'avulsa',
      data: hoje,
      fornecedorId: carnes.body.id,
      numeroNf: '000123',
    }).expect(201);
    expect(compra.body).toMatchObject({ fornecedorId: carnes.body.id, numeroNf: '000123', valorCentavos: 125050 });
    await d({
      descricao: 'X',
      categoria: 'outros',
      valorCentavos: 100,
      tipo: 'avulsa',
      data: hoje,
      fornecedorId: '00000000-0000-0000-0000-000000000000',
    }).expect(404);
    await d({
      descricao: 'X',
      categoria: 'outros',
      valorCentavos: 100,
      tipo: 'avulsa',
      data: hoje,
      numeroNf: 'nota com espaço',
    }).expect(400);

    // Removido da lista, o fornecedor continua aparecendo na despesa antiga.
    await http().delete(`/restaurantes/meu/fornecedores/${carnes.body.id}`).set('Authorization', dono).expect(204);
    const mes = await http()
      .get(`/restaurantes/meu/despesas?mes=${hoje.slice(0, 7)}`)
      .set('Authorization', dono)
      .expect(200);
    expect(mes.body.despesas[0]).toMatchObject({
      numeroNf: '000123',
      fornecedor: { nome: 'Açougue Boi Bom', cnpj: '11.222.333/0001-81' },
    });
    expect((await http().get('/restaurantes/meu/fornecedores').set('Authorization', dono)).body).toHaveLength(1);
    // Editar a despesa mantém fornecedor e NF quando não muda.
    const editada = await http()
      .patch(`/restaurantes/meu/despesas/${compra.body.id}`)
      .set('Authorization', dono)
      .send({ valorCentavos: 130000 })
      .expect(200);
    expect(editada.body).toMatchObject({ numeroNf: '000123', fornecedorId: carnes.body.id, valorCentavos: 130000 });
  });
});
