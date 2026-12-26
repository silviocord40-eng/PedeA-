import type { AddressInfo } from 'node:net';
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

/** Abre o fluxo ao vivo e junta os eventos "pedido" que chegarem. */
async function abrirAoVivo(base: string, token: string, caminho = '/restaurantes/meu/pedidos/ao-vivo') {
  const controle = new AbortController();
  const resposta = await fetch(`${base}${caminho}`, {
    headers: { Authorization: token },
    signal: controle.signal,
  });
  const pedidos: string[] = [];
  let texto = '';
  const leitura = (async () => {
    const decodificador = new TextDecoder();
    try {
      for await (const parte of resposta.body as unknown as AsyncIterable<Uint8Array>) {
        texto += decodificador.decode(parte, { stream: true });
        let fim: number;
        while ((fim = texto.indexOf('\n\n')) >= 0) {
          const bloco = texto.slice(0, fim);
          texto = texto.slice(fim + 2);
          if (/^event: pedido$/m.test(bloco)) pedidos.push(JSON.parse(bloco.match(/^data: (.*)$/m)![1]).pedidoId);
        }
      }
    } catch {
      // fechado pelo teste
    }
  })();
  return {
    resposta,
    pedidos,
    async esperar(n: number) {
      for (let i = 0; i < 100 && pedidos.length < n; i++) await new Promise((r) => setTimeout(r, 20));
      return pedidos;
    },
    async fechar() {
      controle.abort();
      await leitura;
    },
  };
}

describe('painel de pedidos ao vivo', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  let base: string;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    sms = new SmsDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .compile();
    app = modulo.createNestApplication();
    await app.listen(0);
    base = `http://127.0.0.1:${((app.getHttpServer() as unknown as { address(): AddressInfo }).address()).port}`;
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

  async function lojaComMesa(admin: string, celular: string, nome: string, cnpj: string) {
    const dono = await entrar(celular, 'Dono');
    const loja = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome, cnpj, telefone: celular, endereco: 'Rua A, 1' })
      .expect(201);
    await http().post(`/admin/restaurantes/${loja.body.id}/aprovar`).set('Authorization', admin).expect(200);
    await http()
      .patch('/restaurantes/meu/recebimento')
      .set('Authorization', dono)
      .send({ online: true, naEntrega: true })
      .expect(200);
    await http().patch('/restaurantes/meu').set('Authorization', dono).send({ aberto: true }).expect(200);
    const item = await http()
      .post('/restaurantes/meu/itens')
      .set('Authorization', dono)
      .send({ nome: 'Água', precoCentavos: 400 })
      .expect(201);
    const mesa = await http().post('/restaurantes/meu/mesas').set('Authorization', dono).send({ numero: '1' }).expect(201);
    return { dono, loja: loja.body.id as string, itemId: item.body.id as string, codigo: mesa.body.link.split('/').at(-1) as string };
  }

  it('avisa o restaurante na hora de um pedido novo e de cada mudança, e só o dele', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const a = await lojaComMesa(admin, '27955550001', 'Loja A', '11.222.333/0001-81');
    const b = await lojaComMesa(admin, '27955550002', 'Loja B', '11.444.777/0001-61');
    const aoVivoA = await abrirAoVivo(base, a.dono);
    const aoVivoB = await abrirAoVivo(base, b.dono);
    expect(aoVivoA.resposta.status).toBe(200);
    expect(aoVivoA.resposta.headers.get('content-type')).toContain('text/event-stream');

    // O pedido chega e vai sozinho para a cozinha: dois avisos.
    const pedido = await http().post(`/mesas/${a.codigo}/pedidos`).send({ itens: [{ itemId: a.itemId }] }).expect(201);
    expect(await aoVivoA.esperar(2)).toEqual([pedido.body.id, pedido.body.id]);

    await http()
      .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
      .set('Authorization', a.dono)
      .send({ status: 'em_preparo' })
      .expect(200);
    expect(await aoVivoA.esperar(3)).toEqual([pedido.body.id, pedido.body.id, pedido.body.id]);
    expect(aoVivoB.pedidos).toEqual([]);

    await aoVivoA.fechar();
    await aoVivoB.fechar();
  });

  it('avisa o cliente na hora dos pedidos dele (para a fidelidade e o acompanhamento), e só dos dele', async () => {
    const admin = await entrar('27999990000', 'Admin');
    const a = await lojaComMesa(admin, '27955550003', 'Loja C', '11.222.333/0001-81');
    await http()
      .patch(`/restaurantes/meu/itens/${a.itemId}`)
      .set('Authorization', a.dono)
      .send({ fidelidadeMeta: 5 })
      .expect(200);
    const cliente = await entrar('27966660003', 'Cliente');
    const outro = await entrar('27966660004', 'Outro');
    const aoVivo = await abrirAoVivo(base, cliente, '/pedidos/ao-vivo');
    const aoVivoOutro = await abrirAoVivo(base, outro, '/pedidos/ao-vivo');
    expect(aoVivo.resposta.status).toBe(200);
    expect(aoVivo.resposta.headers.get('content-type')).toContain('text/event-stream');

    const pedido = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({ restauranteId: a.loja, formaPagamento: 'debito', tipo: 'retirada', itens: [{ itemId: a.itemId, quantidade: 2 }] })
      .expect(201);
    expect(await aoVivo.esperar(2)).toEqual([pedido.body.id, pedido.body.id]);
    // Na hora em que pede, o cartão de fidelidade já mostra as unidades a caminho.
    const saldo = await http().get(`/lojas/${a.loja}/fidelidade`).set('Authorization', cliente).expect(200);
    expect(saldo.body[0]).toMatchObject({ progresso: 0, faltam: 5, aCaminho: 2 });

    for (const status of ['em_preparo', 'pronto', 'entregue'])
      await http()
        .post(`/restaurantes/meu/pedidos/${pedido.body.id}/status`)
        .set('Authorization', a.dono)
        .send({ status })
        .expect(200);
    expect(await aoVivo.esperar(5)).toHaveLength(5);
    const entregue = await http().get(`/lojas/${a.loja}/fidelidade`).set('Authorization', cliente).expect(200);
    expect(entregue.body[0]).toMatchObject({ progresso: 2, faltam: 3, aCaminho: 0 });
    expect(aoVivoOutro.pedidos).toEqual([]);

    await aoVivo.fechar();
    await aoVivoOutro.fechar();
  });

  it('exige login', async () => {
    const r = await fetch(`${base}/restaurantes/meu/pedidos/ao-vivo`);
    expect(r.status).toBe(401);
    const c = await fetch(`${base}/pedidos/ao-vivo`);
    expect(c.status).toBe(401);
  });
});
