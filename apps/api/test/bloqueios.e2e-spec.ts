import { type Api, subirApi } from './apoio.js';

const HORA_MS = 60 * 60 * 1000;
const daqui = (horas: number) => new Date(Date.now() + horas * HORA_MS).toISOString();
const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];

describe('bloqueios de horário dos profissionais', () => {
  let api: Api;

  beforeEach(async () => {
    process.env.ADMIN_TELEFONES = '+5527999990000';
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  const bloquear = (quem: string, id: string, corpo: object) =>
    api.http().post(`/restaurantes/meu/funcionarios/${id}/bloqueios`).set('Authorization', quem).send(corpo);
  const equipe = async (quem: string) =>
    (await api.http().get('/restaurantes/meu/funcionarios').set('Authorization', quem).expect(200)).body as {
      id: string;
      bloqueadoAte: string | null;
      bloqueios?: { id: string; motivo: string | null }[];
    }[];

  it('entregador bloqueado não pode ser escolhido, e volta quando o bloqueio é excluído', async () => {
    const loja = await api.montarLoja();
    const rui = await loja.contratar('Rui Entregador', 'entregador', '27911110071');
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await api.entrar('27966660061', 'Carla Souza');
    const pedido = (await loja.pedir(cliente, [{ itemId, quantidade: 1 }]).expect(201)).body;
    const entregadores = async () =>
      (await api.http().get('/restaurantes/meu/entregadores').set('Authorization', loja.dono).expect(200)).body;
    const escolher = async () =>
      api
        .http()
        .post(`/restaurantes/meu/pedidos/${pedido.id}/entregador`)
        .set('Authorization', loja.dono)
        .send({ entregadorId: (await entregadores())[0].id });

    // Um bloqueio que ainda não começou não muda nada agora.
    await bloquear(loja.dono, rui.id, { inicio: daqui(5), fim: daqui(6) }).expect(201);
    expect((await entregadores())[0].bloqueadoAte).toBeNull();

    const fim = daqui(2);
    const [novo] = (await bloquear(loja.dono, rui.id, { inicio: daqui(-1), fim, motivo: 'Consulta' }).expect(201)).body;
    expect((await entregadores())[0].bloqueadoAte).toBe(fim);
    const recusado = await escolher();
    expect(recusado.status).toBe(409);
    expect(recusado.body.message).toContain('Rui Entregador está com o horário bloqueado até');

    await api
      .http()
      .delete(`/restaurantes/meu/funcionarios/${rui.id}/bloqueios/${novo.id}`)
      .set('Authorization', loja.dono)
      .expect(204);
    expect((await escolher()).status).toBe(200);
  });

  it('bloqueio de toda semana: o profissional ainda entra no painel, e só o dono vê o motivo', async () => {
    const loja = await api.montarLoja();
    const ana = await loja.contratar('Ana Garçonete', 'garcom', '27911110071');
    const gil = await loja.contratar('Gil Gerente', 'gerente', '27911110072');
    await bloquear(loja.dono, ana.id, { dias: TODOS_OS_DIAS, de: '00:00', ate: '00:00', motivo: 'Licença' }).expect(201);

    const doDono = (await equipe(loja.dono)).find((f) => f.id === ana.id)!;
    expect(doDono.bloqueadoAte).not.toBeNull();
    expect(doDono.bloqueios).toHaveLength(7);
    expect(doDono.bloqueios![0].motivo).toBe('Licença');
    const doGerente = (await equipe(gil.token)).find((f) => f.id === ana.id)!;
    expect(doGerente.bloqueadoAte).not.toBeNull();
    expect(doGerente.bloqueios).toBeUndefined();
    await api.http().get('/restaurantes/meu').set('Authorization', ana.token).expect(200);

    // Só o dono bloqueia e desbloqueia.
    await bloquear(gil.token, ana.id, { dias: [1], de: '12:00', ate: '13:00' }).expect(403);
  });

  it('recusa períodos inválidos e profissional de outra loja', async () => {
    const loja = await api.montarLoja();
    const ana = await loja.contratar('Ana Garçonete', 'garcom', '27911110071');
    for (const corpo of [
      { inicio: daqui(2), fim: daqui(1) },
      { inicio: daqui(-3), fim: daqui(-2) },
      { inicio: 'amanhã', fim: daqui(1) },
      { dias: [], de: '12:00', ate: '13:00' },
      { dias: [7], de: '12:00', ate: '13:00' },
      { dias: [1], de: '12:00', ate: '12:00' },
      { dias: [1], de: '12h', ate: '13:00' },
      {},
    ])
      await bloquear(loja.dono, ana.id, corpo).expect(400);
    await bloquear(loja.dono, '00000000-0000-4000-8000-000000000000', { dias: [1], de: '12:00', ate: '13:00' }).expect(404);
  });
});
