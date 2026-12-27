import { eq } from 'drizzle-orm';
import { DB, type Db } from '../src/db/db.js';
import { pedidos } from '../src/db/schema.js';
import { type Api, subirApi } from './apoio.js';

describe('acompanhar pedidos por dia', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  it('hoje traz os do dia e os antigos não terminados; o dia anterior traz só os dele', async () => {
    const { http, entrar, montarLoja, app } = api;
    const loja = await montarLoja();
    const itemId = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
    const cliente = await entrar('27966660061', 'Cliente');
    const novo = async () => (await loja.pedir(cliente, [{ itemId, quantidade: 1 }]).expect(201)).body.id as string;
    const cancelar = (id: string) =>
      loja.status(loja.dono, id, { status: 'cancelado', motivo: 'Cliente desistiu' }).expect(200);
    const db = app.get<Db>(DB);
    const mudarHora = (id: string, criadoEm: Date) => db.update(pedidos).set({ criadoEm }).where(eq(pedidos.id, id));
    const listar = async (dia: string) =>
      (await http().get(`/restaurantes/meu/pedidos?dia=${dia}`).set('Authorization', loja.dono).expect(200)).body.map(
        (p: { id: string }) => p.id,
      );

    const [aberto, canceladoHoje, abertoOntem, canceladoOntem] = [await novo(), await novo(), await novo(), await novo()];
    await cancelar(canceladoHoje);
    await cancelar(canceladoOntem);
    const hoje = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
    // Meia-noite de Brasília é 3h UTC: um minuto antes ainda é ontem.
    const meiaNoite = Date.parse(`${hoje}T03:00:00Z`);
    await mudarHora(canceladoHoje, new Date(meiaNoite));
    await mudarHora(abertoOntem, new Date(meiaNoite - 60_000));
    await mudarHora(canceladoOntem, new Date(meiaNoite - 120_000));
    const ontem = new Date(Date.parse(`${hoje}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

    expect(await listar('hoje')).toEqual([aberto, canceladoHoje, abertoOntem]);
    expect(await listar(hoje)).toEqual([aberto, canceladoHoje, abertoOntem]);
    expect(await listar(ontem)).toEqual([abertoOntem, canceladoOntem]);
    await http().get('/restaurantes/meu/pedidos?dia=ontem').set('Authorization', loja.dono).expect(400);
  });
});
