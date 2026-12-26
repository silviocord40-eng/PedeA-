import { eq } from 'drizzle-orm';
import { type Api, subirApi } from './apoio.js';
import { DB, type Db } from '../src/db/db.js';
import { contasFiscais, notasFiscais } from '../src/db/schema.js';
import { FiscalService } from '../src/fiscal/fiscal.service.js';
import { HttpFocusNfe } from '../src/fiscal/focus-nfe.js';

const CHAVE = 'chave-de-teste-123';
const PADRAO = { ncm: '2106.90.90', cfop: '5102', csosn: '102' };
const CPF = '529.982.247-25';

/** Faz o papel da Focus NFe: guarda as notas por referência. */
class FocusFalsa extends HttpFocusNfe {
  notas = new Map<string, { status: string; corpo: Record<string, any> }>();
  envios = 0;
  enderecos: string[] = [];
  foraDoAr = false;
  /** Autoriza, mas a resposta se perde no caminho. */
  perdeResposta = false;
  recusar: string | null = null;
  foraDoPrazo = false;
  justificativas: string[] = [];

  override async enviar(endereco: string, init: RequestInit): Promise<Response> {
    const url = new URL(endereco);
    this.enderecos.push(url.origin);
    const responder = (dados: unknown, status = 200) => new Response(JSON.stringify(dados), { status });
    if (this.foraDoAr) return new Response('fora do ar', { status: 503 });
    if ((init.headers as Record<string, string>).Authorization !== `Basic ${btoa(`${CHAVE}:`)}`)
      return new Response('HTTP Basic: Access denied', { status: 401 });
    const corpo = init.body ? JSON.parse(init.body as string) : {};
    const publicar = (ref: string) => {
      const n = this.notas.get(ref)!;
      return n.status === 'erro_autorizacao'
        ? { ref, status: n.status, mensagem_sefaz: this.recusar }
        : { ref, status: n.status, numero: '12', serie: '1', chave_nfe: 'NFe32', caminho_danfe: `/notas/${ref}.html` };
    };
    if (init.method === 'POST') {
      const ref = url.searchParams.get('ref')!;
      if (this.notas.get(ref)?.status === 'autorizado')
        return responder({ codigo: 'already_processed', mensagem: 'A nota fiscal já foi autorizada' }, 422);
      this.envios++;
      this.notas.set(ref, { status: this.recusar ? 'erro_autorizacao' : 'autorizado', corpo });
      if (this.perdeResposta) throw new Error('tempo esgotado');
      return responder(publicar(ref), 201);
    }
    const ref = url.pathname.split('/').at(-1)!;
    const nota = this.notas.get(ref);
    if (!nota) return responder({ codigo: 'nfce_nao_encontrada', mensagem: 'NFC-e não encontrada.' }, 404);
    if (init.method === 'DELETE') {
      if (this.foraDoPrazo) return responder({ status: 'erro_cancelamento', mensagem_sefaz: 'Prazo de cancelamento superior ao previsto.' });
      this.justificativas.push(corpo.justificativa);
      nota.status = 'cancelado';
      return responder({ status: 'cancelado' });
    }
    return responder(publicar(ref));
  }
}

describe('nota fiscal: com ou sem fiscal', () => {
  let api: Api;
  let focus: FocusFalsa;
  let db: Db;
  let loja: Awaited<ReturnType<Api['montarLoja']>>;
  let item: string;

  beforeEach(async () => {
    focus = new FocusFalsa();
    api = await subirApi(undefined, focus);
    db = api.app.get<Db>(DB);
    loja = await api.montarLoja();
    item = await loja.criarItem({ nome: 'X-Burguer', precoCentavos: 2500 });
  });
  afterEach(() => api.app.close());

  const patch = (corpo: object, quem = loja.dono) =>
    api.http().patch('/restaurantes/meu/fiscal').set('Authorization', quem).send(corpo);
  const ligar = () => patch({ ativo: true, chave: CHAVE, padrao: PADRAO }).expect(200);
  const post = (caminho: string, corpo: object = {}, quem = loja.dono) =>
    api.http().post(caminho).set('Authorization', quem).send(corpo);
  const caixa = async () =>
    (await api.http().get('/restaurantes/meu/comandas').set('Authorization', loja.dono).expect(200)).body;
  const comandaDe = async (pedidoId: string) =>
    (await caixa()).comandas.find((c: any) => c.pedido.id === pedidoId);
  /** A nota sai depois da resposta do caixa: espera ela chegar à situação. */
  const esperarNota = async (pedidoId: string, situacao: string) => {
    await vi.waitFor(async () => expect((await comandaDe(pedidoId)).nota?.situacao).toBe(situacao), 5000);
    return (await comandaDe(pedidoId)).nota;
  };
  const balcao = async () => {
    await api.http().patch('/restaurantes/meu').set('Authorization', loja.dono).send({ atendeMesas: false, atendeBalcao: true }).expect(200);
    const p = await post('/restaurantes/meu/balcao/pedidos', { itens: [{ itemId: item, quantidade: 1 }], entregue: true }).expect(201);
    return p.body.id as string;
  };
  const fechar = async (pedidoId: string, corpo: object = { forma: 'debito' }) =>
    post(`/restaurantes/meu/comandas/${(await comandaDe(pedidoId)).id}/fechar`, corpo).expect(200);

  it('começa sem fiscal: fechar a comanda não emite nada', async () => {
    const r = await api.http().get('/restaurantes/meu/fiscal').set('Authorization', loja.dono).expect(200);
    expect(r.body).toMatchObject({ ativo: false, temChave: false, teste: true });
    const pedido = await balcao();
    await fechar(pedido);
    expect((await comandaDe(pedido)).nota).toBeNull();
    expect((await caixa()).emiteNota).toBe(false);
    expect(focus.enderecos).toEqual([]);
  });

  it('para ligar, precisa da chave certa e do padrão dos produtos; só o dono muda', async () => {
    await patch({ ativo: true }).expect(400);
    await patch({ ativo: true, chave: 'chave-errada-000', padrao: PADRAO }).expect(400);
    expect((await patch({ ativo: true, chave: CHAVE }).expect(400)).body.message).toContain('NCM');
    const gerente = await loja.contratar('Gerente', 'gerente', '27944440001');
    await patch({ ativo: false }, gerente.token).expect(403);

    const r = await ligar();
    expect(r.body).toMatchObject({ ativo: true, temChave: true, padrao: { ncm: '21069090' } });
    expect(JSON.stringify(r.body)).not.toContain(CHAVE);
    const [conta] = await db.select().from(contasFiscais);
    expect(conta.chave).not.toContain(CHAVE);
    // Desligar guarda a chave e os códigos para religar.
    expect((await patch({ ativo: false }).expect(200)).body).toMatchObject({ ativo: false, temChave: true });
    await patch({ ativo: true }).expect(200);
    expect(new Set(focus.enderecos)).toEqual(new Set(['https://homologacao.focusnfe.com.br']));
  });

  it('comanda fechada emite a nota; reabrir cancela, e fechar de novo emite outra', async () => {
    await ligar();
    const pedido = await balcao();
    await fechar(pedido, { forma: 'debito', cpf: CPF });
    const nota = await esperarNota(pedido, 'autorizada');
    expect(nota).toMatchObject({ teste: true, numero: '12', url: expect.stringContaining('https://homologacao.focusnfe.com.br/notas/') });
    expect([...focus.notas.values()][0].corpo).toMatchObject({
      cpf_destinatario: '52998224725',
      formas_pagamento: [{ forma_pagamento: '04', valor_pagamento: 25, tipo_integracao: '2' }],
    });

    const { id } = await comandaDe(pedido);
    await post(`/restaurantes/meu/comandas/${id}/reabrir`).expect(200);
    expect([...focus.notas.values()].map((n) => n.status)).toEqual(['cancelado']);
    expect(focus.justificativas[0].length).toBeGreaterThanOrEqual(15);
    await fechar(pedido, { forma: 'credito' });
    await esperarNota(pedido, 'autorizada');
    expect(focus.notas.size).toBe(2);
  });

  it('nota que não dá mais para cancelar segura a comanda fechada', async () => {
    await ligar();
    const pedido = await balcao();
    await fechar(pedido);
    await esperarNota(pedido, 'autorizada');
    focus.foraDoPrazo = true;
    const { id } = await comandaDe(pedido);
    const r = await post(`/restaurantes/meu/comandas/${id}/reabrir`).expect(409);
    expect(r.body.message).toContain('Prazo');
    expect(await comandaDe(pedido)).toMatchObject({ situacao: 'fechada', nota: { situacao: 'autorizada', naoCancelou: false } });
  });

  it('emissor fora do ar não atrapalha o caixa, e a mesma nota nunca sai duas vezes', async () => {
    await ligar();
    const pedido = await balcao();
    focus.perdeResposta = true;
    await fechar(pedido);
    await vi.waitFor(async () => expect((await comandaDe(pedido)).nota.mensagem).toContain('tenta de novo'), 5000);
    focus.perdeResposta = false;
    await db.update(notasFiscais).set({ proximaTentativaEm: new Date(0) });
    await api.app.get(FiscalService).processarFila();
    await esperarNota(pedido, 'autorizada');
    expect(focus.envios).toBe(1);
  });

  it('nota recusada pela Sefaz mostra o motivo e sai depois de corrigida', async () => {
    await ligar();
    focus.recusar = 'Rejeição: NCM inexistente';
    const pedido = await balcao();
    await fechar(pedido);
    const nota = await esperarNota(pedido, 'rejeitada');
    expect(nota.mensagem).toBe('Rejeição: NCM inexistente');
    expect((await api.http().get('/restaurantes/meu/fiscal').set('Authorization', loja.dono)).body.paraCorrigir).toBe(1);
    focus.recusar = null;
    await api.http().patch(`/restaurantes/meu/itens/${item}`).set('Authorization', loja.dono).send({ ncm: '16025000' }).expect(200);
    const r = await post(`/restaurantes/meu/fiscal/notas/${nota.id}/corrigir`).expect(200);
    expect(r.body.situacao).toBe('autorizada');
    expect([...focus.notas.values()][0].corpo.items[0].codigo_ncm).toBe('16025000');
    await post(`/restaurantes/meu/fiscal/notas/${nota.id}/corrigir`).expect(409);
  });

  it('entrega paga pelo app: pede CPF, emite quando fica pronta e o cliente vê o link', async () => {
    await ligar();
    const publico = await api.http().get(`/lojas/${loja.lojaId}/cardapio`).expect(200);
    expect(publico.body.restaurante.emiteNota).toBe(true);
    expect(JSON.stringify(publico.body)).not.toContain('csosn');

    const cliente = await api.entrar('27966660061', 'Maria da Silva');
    const itens = [{ itemId: item, quantidade: 1 }];
    const pix = { formaPagamento: 'pix', endereco: 'Rua Sete, 10 - Centro, Vila Velha - ES, 29100-300' };
    expect((await loja.pedir(cliente, itens, pix).expect(400)).body.message).toContain('CPF');
    await loja.pedir(cliente, itens, { ...pix, cpf: '111.111.111-11' }).expect(400);
    const p = await loja.pedir(cliente, itens, { ...pix, cpf: CPF }).expect(201);
    expect(p.body).not.toHaveProperty('cpfNota');
    await api.http().post(`/pagamentos/simulado/${p.body.pagamento.id}/confirmar`).expect(200);
    await loja.status(loja.dono, p.body.id, { status: 'em_preparo' }).expect(200);
    expect((await comandaDe(p.body.id)).nota).toBeNull();
    await loja.status(loja.dono, p.body.id, { status: 'pronto' }).expect(200);
    await esperarNota(p.body.id, 'autorizada');
    expect([...focus.notas.values()][0].corpo).toMatchObject({ presenca_comprador: '4', bairro_destinatario: 'Centro' });
    const visto = await api.http().get(`/pedidos/${p.body.id}`).set('Authorization', cliente).expect(200);
    expect(visto.body.nota).toMatchObject({ teste: true, url: expect.stringContaining('/notas/') });

    // O caixa confere depois: continua uma nota só, mesmo reabrindo.
    await fechar(p.body.id, {});
    await post(`/restaurantes/meu/comandas/${(await comandaDe(p.body.id)).id}/reabrir`).expect(200);
    expect(focus.notas.size).toBe(1);
    expect([...focus.notas.values()][0].status).toBe('autorizado');
  });

  it('endereço incompleto: o caixa completa e a nota sai; cancelar o pedido cancela a nota', async () => {
    await ligar();
    const cliente = await api.entrar('27966660061', 'Maria da Silva');
    const p = await loja.pedir(cliente, [{ itemId: item, quantidade: 1 }], { cpf: CPF }).expect(201);
    await fechar(p.body.id, {});
    const nota = await esperarNota(p.body.id, 'rejeitada');
    expect(nota.mensagem).toContain('bairro');
    expect(focus.envios).toBe(0);
    await loja.excluir(loja.dono, p.body.id, { motivo: 'Lançado errado' }).expect(409);
    const r = await post(`/restaurantes/meu/fiscal/notas/${nota.id}/corrigir`, { bairro: 'Centro', cidade: 'Vila Velha', uf: 'es' }).expect(200);
    expect(r.body.situacao).toBe('autorizada');
    await loja.status(loja.dono, p.body.id, { status: 'cancelado', motivo: 'Cliente desistiu' }).expect(200);
    await vi.waitFor(async () => expect((await db.select().from(notasFiscais))[0].situacao).toBe('cancelada'), 5000);
    expect(focus.justificativas[0]).toContain('Cliente desistiu');
    // O registro da nota fica, mesmo com o pedido excluído.
    await loja.excluir(loja.dono, p.body.id, { motivo: 'Lançado errado' });
    expect(await db.select().from(notasFiscais).where(eq(notasFiscais.id, nota.id))).toHaveLength(1);
  });

  it('mesa fechada de uma vez: uma nota só, com a forma de pagamento obrigatória', async () => {
    await ligar();
    const mesa = (await post('/restaurantes/meu/mesas', { numero: '1' }).expect(201)).body;
    const codigo = mesa.link.split('/').at(-1);
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const p = await api.http().post(`/mesas/${codigo}/pedidos`).send({ nome: 'Ana', itens: [{ itemId: item, quantidade: 1 }] }).expect(201);
      ids.push(p.body.id);
      for (const status of ['em_preparo', 'pronto', 'servido']) await loja.status(loja.dono, p.body.id, { status }).expect(200);
    }
    await post(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`).expect(400);
    await post(`/restaurantes/meu/mesas/${mesa.id}/fechar-conta`, { forma: 'pix' }).expect(200);
    const nota = await esperarNota(ids[0], 'autorizada');
    expect(nota.comandas).toEqual([1, 2]);
    expect((await comandaDe(ids[1])).nota.id).toBe(nota.id);
    expect(focus.notas.size).toBe(1);
    expect([...focus.notas.values()][0].corpo).toMatchObject({ formas_pagamento: [{ forma_pagamento: '20', valor_pagamento: 50 }] });
  });
});
