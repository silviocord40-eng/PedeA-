import { LIMITES } from '../src/auth/limite-tentativas.js';
import { type Api, subirApi } from './apoio.js';

describe('segurança da conta', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  it('o cliente exclui a conta: os dados pessoais saem e o pedido continua nos números da loja', async () => {
    const { http, sms, montarLoja } = api;
    const loja = await montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const telefone = '27966660061';
    await http().post('/auth/codigo').send({ telefone }).expect(202);
    const conta = await http()
      .post('/auth/cadastrar')
      .send({ nome: 'Carla Souza', telefone, senha: 'segredo1', codigo: sms.ultimo.get(`+55${telefone}`) })
      .expect(201);
    const cliente = `Bearer ${conta.body.token}`;
    const excluir = (corpo: object, quem = cliente) => http().delete('/auth/eu').set('Authorization', quem).send(corpo);

    const pedido = await loja.pedir(cliente, [{ itemId, quantidade: 1 }], { tipo: 'retirada', formaPagamento: 'debito' }).expect(201);
    await excluir({}).expect(400);
    await excluir({ senha: 'errada1' }).expect(401);
    expect((await excluir({ senha: 'segredo1' }).expect(409)).body.message).toContain('pedido em andamento');
    for (const status of ['em_preparo', 'pronto', 'entregue']) await loja.status(loja.dono, pedido.body.id, { status }).expect(200);
    await excluir({ senha: 'segredo1' }).expect(204);

    await http().get('/auth/eu').set('Authorization', cliente).expect(401);
    await http().post('/auth/login').send({ telefone, senha: 'segredo1' }).expect(401);
    const painel = await http().get('/restaurantes/meu/pedidos?todos=sim').set('Authorization', loja.dono).expect(200);
    expect(painel.body[0]).toMatchObject({ id: pedido.body.id, totalCentavos: 2500, nomeCliente: null, telefoneCliente: null });
    expect(JSON.stringify(painel.body)).not.toContain('Carla');
    // Conta do trabalho não se apaga por aqui.
    await excluir({}, loja.dono).expect(403);
    // O mesmo celular começa do zero, só com o celular.
    const deNovo = await http().post('/auth/telefone').send({ telefone, nome: 'Carla Nova' }).expect(200);
    // A sessão só com o celular não apaga conta: qualquer um poderia digitar o número.
    await excluir({}, `Bearer ${deNovo.body.token}`).expect(403);
  });

  it('muitas senhas erradas da mesma internet travam só aquela internet', async () => {
    const { http } = api;
    const tentar = (ip: string, i: number) =>
      http()
        .post('/auth/login')
        .set('cf-connecting-ip', ip)
        .send({ telefone: `279${String(10000000 + i)}`, senha: 'chute123' });
    for (let i = 0; i < LIMITES.erros; i++) await tentar('203.0.113.7', i).expect(401);
    const travado = await tentar('203.0.113.7', 99).expect(429);
    expect(travado.body.message).toContain('Muitas tentativas');
    await tentar('203.0.113.8', 99).expect(401);
  });
});
