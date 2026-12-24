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

describe('cardápio das mesas (digital ou manual), painel das mesas e cardápio impresso', () => {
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

  async function preparar() {
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550071', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca da Praia', cnpj: '11.222.333/0001-81', telefone: '27955550071', endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${r.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const cat = await http().post('/restaurantes/meu/categorias').set('Authorization', dono).send({ nome: 'Pratos' }).expect(201);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Moqueca Capixaba', descricao: 'Peixe com pirão', precoCentavos: 8900, categoriaId: cat.body.id })
      .expect(201);
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '5' }).expect(201);
    const codigo = String(mesa.body.link).split('/mesa/')[1];
    return { dono, restauranteId: r.body.id as string, item: item.body, mesa: mesa.body, codigo };
  }

  it('o dono escolhe o cardápio manual: o cliente só vê, e o garçom lança o pedido pelo painel', async () => {
    const { dono, item, mesa, codigo } = await preparar();

    // Padrão: digital, o cliente pede pelo QR Code.
    expect((await http().get('/restaurantes/meu').set('Authorization', dono).expect(200)).body.cardapioMesa).toBe('digital');
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.restaurante.cardapioMesa).toBe('digital');

    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ cardapioMesa: 'papel' }).expect(400);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ cardapioMesa: 'manual' }).expect(200);
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.restaurante.cardapioMesa).toBe('manual');

    const peloQr = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: item.id, quantidade: 1 }] })
      .expect(409);
    expect(peloQr.body.message).toContain('garçom');

    // Mesa livre no painel.
    let mesas = (await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200)).body;
    expect(mesas[0].situacao).toBe('livre');

    const lancado = await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/pedidos`)
      .set('Authorization', dono)
      .send({ itens: [{ itemId: item.id, quantidade: 2 }], nome: 'João', observacao: 'sem coentro' })
      .expect(201);
    expect(lancado.body.modo).toBe('mesa');
    expect(lancado.body.totalCentavos).toBe(17800);

    mesas = (await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200)).body;
    expect(mesas[0].situacao).toBe('em_andamento');
    expect(mesas[0].conta.totalCentavos).toBe(17800);

    // A comanda aparece para o cliente pelo QR Code, e ele pode pedir a conta.
    await http().post(`/mesas/${codigo}/fechar-comanda`).send({ forma: 'pix' }).expect(200);
    mesas = (await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200)).body;
    expect(mesas[0].situacao).toBe('pediu_conta');

    // Fechar a mesa manualmente: com pedido em andamento não deixa; depois de servido, fecha.
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`)
      .set('Authorization', dono)
      .send({ forma: 'pix' })
      .expect(409);
    for (const status of ['em_preparo', 'pronto', 'servido'])
      await http()
        .post(`/restaurantes/meu/pedidos/${lancado.body.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`)
      .set('Authorization', dono)
      .send({ forma: 'pix' })
      .expect(200);
    mesas = (await http().get('/restaurantes/meu/mesas').set('Authorization', dono).expect(200)).body;
    expect(mesas[0].situacao).toBe('livre');
  });

  it('somente delivery: as mesas param de receber pedidos e voltam do jeito que estavam', async () => {
    const { dono, item, mesa, codigo } = await preparar();
    const ajustar = (corpo: object) => http().patch('/restaurantes/meu').set('Authorization', dono).send(corpo);
    const pedirNaMesa = () =>
      http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId: item.id, quantidade: 1 }] });

    // Padrão: atende nas mesas.
    expect((await http().get('/restaurantes/meu').set('Authorization', dono).expect(200)).body.atendeMesas).toBe(true);

    // Com conta aberta não muda, e a mensagem diz qual mesa fechar.
    const pedido = await pedirNaMesa().expect(201);
    expect((await ajustar({ atendeMesas: false }).expect(409)).body.message).toContain('mesa 5');
    for (const status of ['em_preparo', 'pronto', 'servido'])
      await http()
        .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`)
      .set('Authorization', dono)
      .send({ forma: 'pix' })
      .expect(200);

    expect((await ajustar({ atendeMesas: false }).expect(200)).body.atendeMesas).toBe(false);
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.restaurante.atendeMesas).toBe(false);
    expect((await pedirNaMesa().expect(409)).body.message).toContain('não está atendendo nas mesas');
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/pedidos`)
      .set('Authorization', dono)
      .send({ itens: [{ itemId: item.id, quantidade: 1 }] })
      .expect(409);

    // De volta às mesas: a mesma mesa e o mesmo QR Code continuam valendo.
    await ajustar({ atendeMesas: true }).expect(200);
    await pedirNaMesa().expect(201);
  });

  it('balcão e delivery: a equipe lança a venda, o caixa recebe e ela entra nos relatórios', async () => {
    const { dono, item, codigo } = await preparar();
    const ajustar = (corpo: object) => http().patch('/restaurantes/meu').set('Authorization', dono).send(corpo);
    const vender = (corpo: object = {}, quem = dono) =>
      http()
        .post('/restaurantes/meu/balcao/pedidos')
        .set('Authorization', quem)
        .send({ itens: [{ itemId: item.id, quantidade: 1 }], ...corpo });

    // Só com o modo ligado; mesas e balcão não ficam ligados juntos.
    await vender().expect(409);
    await ajustar({ atendeMesas: true, atendeBalcao: true }).expect(400);
    expect((await ajustar({ atendeBalcao: true }).expect(200)).body).toMatchObject({
      atendeBalcao: true,
      atendeMesas: false,
    });
    await http().post(`/mesas/${codigo}/pedidos`).send({ itens: [{ itemId: item.id, quantidade: 1 }] }).expect(409);

    // Pela cozinha: anda até o cliente pegar no balcão.
    const venda = (await vender({ nome: 'João' }).expect(201)).body;
    expect(venda).toMatchObject({ modo: 'balcao', status: 'aceito', totalCentavos: 8900, nomeCliente: 'João' });
    for (const status of ['em_preparo', 'pronto', 'entregue'])
      await http()
        .post(`/restaurantes/meu/pedidos/${venda.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);

    // O caixa recebe em dinheiro, com troco.
    const fechada = await http()
      .post(`/restaurantes/meu/comandas/${venda.comanda.id}/fechar`)
      .set('Authorization', dono)
      .send({ forma: 'dinheiro', recebidoCentavos: 10000 })
      .expect(200);
    expect(fechada.body).toMatchObject({ situacao: 'fechada', trocoCentavos: 1100 });

    // Já entregue: não passa pela cozinha e pode ser excluída só enquanto o caixa não recebeu.
    const naHora = (await vender({ entregue: true }).expect(201)).body;
    expect(naHora.status).toBe('entregue');
    const errada = (await vender({ entregue: true }).expect(201)).body;
    const excluir = (id: string) =>
      http().delete(`/restaurantes/meu/pedidos/${id}`).set('Authorization', dono).send({ motivo: 'Lançado errado' });
    expect((await excluir(errada.id)).status).toBeLessThan(300);
    await excluir(venda.id).expect(409);

    // Cancelada antes de sair da cozinha: conta nos cancelados.
    const cancelada = (await vender().expect(201)).body;
    await http()
      .post(`/restaurantes/meu/pedidos/${cancelada.id}/status`)
      .set('Authorization', dono)
      .send({ status: 'cancelado', motivo: 'Cliente desistiu' })
      .expect(200);

    const metricas = (await http().get('/restaurantes/meu/metricas').set('Authorization', dono).expect(200)).body;
    expect(metricas.porModo.balcao).toEqual({ pedidos: 2, faturamentoCentavos: 17800 });
    expect(metricas.porPagamento.no_local.pedidos).toBe(2);
    expect(metricas.resumo.cancelados).toBe(1);
    const soBalcao = await http()
      .get('/restaurantes/meu/metricas?modo=balcao')
      .set('Authorization', dono)
      .expect(200);
    expect(soBalcao.body.resumo.pedidos).toBe(2);

    // O atendente lança; o cozinheiro não.
    const profissional = async (nome: string, telefone: string, cargo: string) => {
      await http()
        .post('/restaurantes/meu/funcionarios')
        .set('Authorization', dono)
        .send({ nome, telefone, cargo, senha: 'segredo1' })
        .expect(201);
      const login = await http().post('/auth/login').send({ telefone, senha: 'segredo1' }).expect(200);
      return `Bearer ${login.body.token}`;
    };
    await vender({}, await profissional('Ana', '27955550075', 'atendente')).expect(201);
    await vender({}, await profissional('Caio', '27955550076', 'cozinheiro')).expect(403);

    // Voltar a atender nas mesas desliga o balcão.
    expect((await ajustar({ atendeMesas: true }).expect(200)).body.atendeBalcao).toBe(false);
    await vender().expect(409);
  });

  it('só o dono escolhe se atende nas mesas, mesmo com a gerência acessando Minha loja', async () => {
    const { dono } = await preparar();
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Gil', telefone: '27955550074', cargo: 'gerente', senha: 'segredo1' })
      .expect(201);
    const login = await http().post('/auth/login').send({ telefone: '27955550074', senha: 'segredo1' }).expect(200);
    const gerente = `Bearer ${login.body.token}`;
    await http().patch('/restaurantes/meu').set('Authorization', gerente).send({ atendeMesas: false }).expect(403);
    await http().patch('/restaurantes/meu').set('Authorization', gerente).send({ descricao: 'Ok' }).expect(200);
  });

  it('só o dono escolhe o cardápio das mesas; o garçom lança pedido na mesa', async () => {
    const { dono, item, mesa } = await preparar();
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Ana', telefone: '27955550072', cargo: 'garcom', senha: 'segredo1' })
      .expect(201);
    const login = await http().post('/auth/login').send({ telefone: '27955550072', senha: 'segredo1' }).expect(200);
    const garcom = `Bearer ${login.body.token}`;
    await http().patch('/restaurantes/meu').set('Authorization', garcom).send({ cardapioMesa: 'manual' }).expect(403);
    await http()
      .post(`/restaurantes/meu/mesas/${mesa.id}/pedidos`)
      .set('Authorization', garcom)
      .send({ itens: [{ itemId: item.id, quantidade: 1 }] })
      .expect(201);
  });

  it('o garçom só com acesso a Mesas marca na tela dele que levou o pedido do QR Code à mesa', async () => {
    const { dono, item, codigo } = await preparar();
    await http()
      .patch('/restaurantes/meu')
      .set('Authorization', dono)
      .send({ permissoesCargos: { garcom: ['mesas'] } })
      .expect(200);
    await http()
      .post('/restaurantes/meu/funcionarios')
      .set('Authorization', dono)
      .send({ nome: 'Bia', telefone: '27955550073', cargo: 'garcom', senha: 'segredo1' })
      .expect(201);
    const login = await http().post('/auth/login').send({ telefone: '27955550073', senha: 'segredo1' }).expect(200);
    const garcom = `Bearer ${login.body.token}`;

    const pedido = await http()
      .post(`/mesas/${codigo}/pedidos`)
      .send({ itens: [{ itemId: item.id, quantidade: 2 }], observacao: 'bem quente' })
      .expect(201);

    // Na tela Mesas o garçom vê os itens de cada pedido.
    const mesas = (await http().get('/restaurantes/meu/mesas').set('Authorization', garcom).expect(200)).body;
    expect(mesas[0].conta.pedidos[0].itens[0]).toMatchObject({ nome: 'Moqueca Capixaba', quantidade: 2 });

    // O resto do andamento continua com quem cuida dos pedidos e da cozinha.
    await http()
      .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
      .set('Authorization', garcom)
      .send({ status: 'em_preparo' })
      .expect(403);
    for (const status of ['em_preparo', 'pronto'])
      await http()
        .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
        .set('Authorization', dono)
        .send({ status })
        .expect(200);

    const servido = await http()
      .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
      .set('Authorization', garcom)
      .send({ status: 'servido' })
      .expect(200);
    expect(servido.body.status).toBe('servido');
    expect((await http().get(`/mesas/${codigo}`).expect(200)).body.conta.pedidos[0].status).toBe('servido');
  });

  it('o cardápio sai em PDF para baixar e numa página pronta para imprimir', async () => {
    const { restauranteId } = await preparar();
    const pdf = await http()
      .get(`/lojas/${restauranteId}/cardapio/pdf`)
      .buffer(true)
      .parse((res, fim) => {
        const partes: Buffer[] = [];
        res.on('data', (b: Buffer) => partes.push(b));
        res.on('end', () => fim(null, Buffer.concat(partes)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).toContain('cardapio-moqueca-da-praia.pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const html = await http().get(`/lojas/${restauranteId}/cardapio/imprimir`).expect(200);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.text).toContain('Moqueca Capixaba');
    expect(html.text).toContain('Pratos');
    expect(html.text).toContain('window.print()');
  });
});
