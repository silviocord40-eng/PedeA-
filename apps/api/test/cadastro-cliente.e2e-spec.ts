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

describe('cadastro do cliente e endereço pelo Google Maps', () => {
  let app: INestApplication<App>;
  let sms: SmsDeTeste;
  const http = () => request(app.getHttpServer());

  async function iniciar() {
    sms = new SmsDeTeste();
    const modulo = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EnviadorSms)
      .useValue(sms)
      .compile();
    app = modulo.createNestApplication();
    await app.init();
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    delete process.env.GOOGLE_MAPS_API_KEY;
    await app.close();
  });

  async function entrar(celular: string, nome?: string): Promise<string> {
    await http().post('/auth/codigo').send({ telefone: celular }).expect(202);
    const res = await http()
      .post('/auth/entrar')
      .send({ telefone: celular, codigo: sms.ultimo.get(`+55${celular}`), nome })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  it('o pedido guarda nome, celular e ponto do mapa; no próximo login os dados já vêm preenchidos', async () => {
    await iniciar();
    const admin = await entrar('27999990000', 'Admin');
    const dono = await entrar('27955550051', 'Dono');
    const r = await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso', cnpj: '11.222.333/0001-81', telefone: '27955550051', endereco: 'Rua A, 1' })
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
      .send({ nome: 'X-Burguer', precoCentavos: 2500 })
      .expect(201);

    const cliente = await entrar('27966660051', 'Zé');
    const pedido = await http()
      .post('/pedidos')
      .set('Authorization', cliente)
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 1 }],
        formaPagamento: 'dinheiro',
        nome: 'José da Silva Santos',
        endereco: 'Rua Sete de Setembro, 100 - Centro, Vila Velha - ES',
        complemento: 'Apto 302',
        latitude: -20.33,
        longitude: -40.29,
      })
      .expect(201);
    expect(pedido.body).toMatchObject({
      nomeCliente: 'José da Silva Santos',
      telefoneCliente: '+5527966660051',
      enderecoEntrega: 'Rua Sete de Setembro, 100 - Centro, Vila Velha - ES',
      complementoEntrega: 'Apto 302',
      latitudeEntrega: -20.33,
      longitudeEntrega: -40.29,
    });

    // O restaurante (e o entregador) veem o nome, o celular e o ponto exato.
    const doRestaurante = await http().get('/restaurantes/meu/pedidos').set('Authorization', dono).expect(200);
    expect(doRestaurante.body[0]).toMatchObject({ nomeCliente: 'José da Silva Santos', latitudeEntrega: -20.33 });

    // O dono vê o cliente na lista de clientes, com o total.
    await http()
      .post('/pedidos')
      .set('Authorization', await entrar('27966660054', 'Maria Clara'))
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 2 }],
        formaPagamento: 'debito',
        endereco: 'Rua B, 2',
      })
      .expect(201);
    const lista = await http().get('/restaurantes/meu/clientes').set('Authorization', dono).expect(200);
    expect(lista.body.total).toBe(2);
    expect(lista.body.clientes.map((c: { nome: string }) => c.nome)).toEqual(['Maria Clara', 'José da Silva Santos']);
    expect(lista.body.clientes[1]).toMatchObject({
      telefone: '+5527966660051',
      endereco: 'Rua Sete de Setembro, 100 - Centro, Vila Velha - ES',
      complemento: 'Apto 302',
      pedidos: 1,
      gastoCentavos: 2500,
    });
    const busca = await http().get('/restaurantes/meu/clientes?busca=jose').set('Authorization', dono).expect(200);
    expect(busca.body).toMatchObject({ total: 2, clientes: [{ nome: 'José da Silva Santos' }] });
    // O cliente não vê a lista.
    await http().get('/restaurantes/meu/clientes').set('Authorization', cliente).expect(404);

    // Ao entrar de novo com o mesmo celular, o app lê o cadastro e preenche tudo.
    const denovo = cliente;
    const eu = await http().get('/auth/eu').set('Authorization', denovo).expect(200);
    expect(eu.body).toMatchObject({
      nome: 'José da Silva Santos',
      telefone: '+5527966660051',
      endereco: 'Rua Sete de Setembro, 100 - Centro, Vila Velha - ES',
      complemento: 'Apto 302',
      latitude: -20.33,
      longitude: -40.29,
    });

    // Editar o cadastro: endereço novo sem ponto apaga o ponto antigo.
    const editado = await http()
      .patch('/auth/eu')
      .set('Authorization', denovo)
      .send({ endereco: 'Av. Champagnat, 50', complemento: null })
      .expect(200);
    expect(editado.body).toMatchObject({ endereco: 'Av. Champagnat, 50', complemento: null, latitude: null });
    await http().patch('/auth/eu').set('Authorization', denovo).send({ nome: 'Zé' }).expect(400);
    await http().patch('/auth/eu').set('Authorization', denovo).send({ latitude: 200, longitude: 0 }).expect(400);
  });

  it('primeiro acesso: o código continua valendo enquanto o cliente informa o nome', async () => {
    await iniciar();
    await http().post('/auth/codigo').send({ telefone: '27966660055' }).expect(202);
    const codigo = sms.ultimo.get('+5527966660055');
    const semNome = await http().post('/auth/entrar').send({ telefone: '27966660055', codigo }).expect(400);
    expect(semNome.body.message).toContain('informe seu nome');
    await http().post('/auth/entrar').send({ telefone: '27966660055', codigo: '000000' }).expect(401);
    const r = await http()
      .post('/auth/entrar')
      .send({ telefone: '27966660055', codigo, nome: 'Lia Moreira' })
      .expect(200);
    expect(r.body.usuario.nome).toBe('Lia Moreira');
    // Depois de usado, o código não vale mais.
    await http().post('/auth/entrar').send({ telefone: '27966660055', codigo }).expect(401);
  });

  it('sem chave do Google, a busca fica desligada e o cliente digita o endereço', async () => {
    await iniciar();
    const cliente = await entrar('27966660052', 'Ana');
    await http().get('/enderecos/busca').expect(401);
    expect((await http().get('/enderecos/busca').set('Authorization', cliente).expect(200)).body).toEqual({
      disponivel: false,
    });
    await http()
      .get('/enderecos/sugestoes?texto=Rua%20Sete&sessao=abcdefgh12')
      .set('Authorization', cliente)
      .expect(503);
    const rev = await http().get('/enderecos/reverso?latitude=-20.3&longitude=-40.3').set('Authorization', cliente);
    expect(rev.body).toEqual({ endereco: null, latitude: -20.3, longitude: -40.3 });
  });

  it('com a chave, busca sugestões e o ponto exato no Google', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'chave-de-teste';
    await iniciar();
    const cliente = await entrar('27966660053', 'Bia');
    const chamadas: { url: string; init?: RequestInit }[] = [];
    const fetchReal = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const u = String(url);
      if (!u.includes('googleapis.com')) return fetchReal(url, init);
      chamadas.push({ url: u, init });
      const json = u.includes('places:autocomplete')
        ? {
            suggestions: [
              {
                placePrediction: {
                  placeId: 'ChIJabc123456789',
                  text: { text: 'Rua Sete de Setembro, 100 - Centro, Vila Velha - ES, Brasil' },
                  structuredFormat: {
                    mainText: { text: 'Rua Sete de Setembro, 100' },
                    secondaryText: { text: 'Centro, Vila Velha - ES, Brasil' },
                  },
                },
              },
            ],
          }
        : u.includes('/places/')
          ? {
              formattedAddress: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-000, Brasil',
              location: { latitude: -20.33, longitude: -40.29 },
            }
          : {
              status: 'OK',
              results: [{ formatted_address: 'Av. Hugo Musso, 10 - Praia da Costa, Vila Velha - ES, Brasil' }],
            };
      return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
    });

    expect((await http().get('/enderecos/busca').set('Authorization', cliente).expect(200)).body.disponivel).toBe(true);
    const sug = await http()
      .get('/enderecos/sugestoes?texto=Rua%20Sete%20100&sessao=abcdefgh12&cidade=Vila%20Velha')
      .set('Authorization', cliente)
      .expect(200);
    expect(sug.body).toEqual([
      { id: 'ChIJabc123456789', principal: 'Rua Sete de Setembro, 100', secundario: 'Centro, Vila Velha - ES, Brasil' },
    ]);
    expect(JSON.parse(String(chamadas[0]!.init!.body))).toMatchObject({
      input: 'Rua Sete 100, Vila Velha',
      sessionToken: 'abcdefgh12',
      includedRegionCodes: ['br'],
    });
    const det = await http()
      .get('/enderecos/detalhe?id=ChIJabc123456789&sessao=abcdefgh12')
      .set('Authorization', cliente)
      .expect(200);
    expect(det.body).toEqual({
      endereco: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-000',
      latitude: -20.33,
      longitude: -40.29,
    });
    const rev = await http()
      .get('/enderecos/reverso?latitude=-20.33&longitude=-40.28')
      .set('Authorization', cliente)
      .expect(200);
    expect(rev.body.endereco).toBe('Av. Hugo Musso, 10 - Praia da Costa, Vila Velha - ES');
    // A chave nunca vai para o app.
    expect(JSON.stringify([sug.body, det.body, rev.body])).not.toContain('chave-de-teste');
  });

  it('só com o celular: cadastra no primeiro acesso e, na volta, vê os dados mascarados e pede no endereço salvo', async () => {
    await iniciar();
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
      .send({ nome: 'X-Burguer', precoCentavos: 2500 })
      .expect(201);

    // Primeiro acesso: sem nome não dá; com nome, cria e salva o endereço na hora.
    const semNome = await http().post('/auth/telefone').send({ telefone: '27966660061' }).expect(400);
    expect(semNome.body.message).toContain('informe seu nome');
    const primeiro = await http()
      .post('/auth/telefone')
      .send({ telefone: '27966660061', nome: 'Marina Souza Alves' })
      .expect(200);
    const t1 = `Bearer ${primeiro.body.token}`;
    expect(primeiro.body.usuario).toMatchObject({ nome: 'Marina Souza Alves', endereco: null });
    const salvo = await http()
      .patch('/auth/eu')
      .set('Authorization', t1)
      .send({ endereco: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300', complemento: 'Apto 302' })
      .expect(200);
    expect(salvo.body.endereco).toBe('R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300');
    // Na mesma sessão, ainda dá para corrigir.
    await http().patch('/auth/eu').set('Authorization', t1).send({ complemento: 'Apto 303' }).expect(200);
    const antigo = await http()
      .post('/pedidos')
      .set('Authorization', t1)
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 1 }],
        formaPagamento: 'dinheiro',
        usarEnderecoSalvo: true,
      })
      .expect(201);
    expect(antigo.body).toMatchObject({
      enderecoEntrega: expect.stringContaining('Sete de Setembro, 100'),
      complementoEntrega: 'Apto 303',
    });
    // Fora de casa: entrega onde a cliente está agora, e o endereço de casa continua salvo.
    const noTrabalho = await http()
      .post('/pedidos')
      .set('Authorization', t1)
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 1 }],
        formaPagamento: 'dinheiro',
        foraDeCasa: true,
        endereco: 'Av. Champagnat, 500 - Praia da Costa, Vila Velha - ES',
        complemento: 'Sala 12',
      })
      .expect(201);
    expect(noTrabalho.body).toMatchObject({
      enderecoEntrega: 'Av. Champagnat, 500 - Praia da Costa, Vila Velha - ES',
      complementoEntrega: 'Sala 12',
    });
    expect((await http().get('/auth/eu').set('Authorization', t1)).body).toMatchObject({
      endereco: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300',
      complemento: 'Apto 303',
    });
    // A sessão só com o celular não entra nas outras áreas.
    await http().get('/restaurantes/meu').set('Authorization', t1).expect(403);
    await http().get('/entregador/entregas').set('Authorization', t1).expect(403);

    // Volta outro dia (outra sessão): primeiro nome e endereço mascarados.
    await new Promise((ok) => setTimeout(ok, 1100));
    const volta = await http().post('/auth/telefone').send({ telefone: '27966660061' }).expect(200);
    const t2 = `Bearer ${volta.body.token}`;
    expect(volta.body.usuario).toMatchObject({
      nome: 'Marina',
      endereco: 'R. Sete de Setembro, 1** - Centro, Vila Velha - ES',
      complemento: '•••',
      latitude: null,
      mascarado: true,
    });
    expect((await http().get('/auth/eu').set('Authorization', t2)).body.endereco).toBe(
      'R. Sete de Setembro, 1** - Centro, Vila Velha - ES',
    );
    // Não troca o que estava salvo.
    await http()
      .patch('/auth/eu')
      .set('Authorization', t2)
      .send({ endereco: 'Rua do Estranho, 1', nome: 'Estranho' })
      .expect(200);
    // Pedido antigo: sem endereço completo nem código; não dá para cancelar.
    const lista = (await http().get('/pedidos').set('Authorization', t2).expect(200)).body;
    expect(lista.find((p: { id: string }) => p.id === antigo.body.id)).toMatchObject({
      mascarado: true,
      enderecoEntrega: 'R. Sete de Setembro, 1** - Centro, Vila Velha - ES',
      complementoEntrega: null,
    });
    const detalheAntigo = (await http().get(`/pedidos/${antigo.body.id}`).set('Authorization', t2).expect(200)).body;
    expect(detalheAntigo.codigoEntrega).toBeUndefined();
    await http().post(`/pedidos/${antigo.body.id}/cancelar`).set('Authorization', t2).expect(403);
    // Novo pedido no endereço salvo: a loja recebe o endereço completo.
    const novo = await http()
      .post('/pedidos')
      .set('Authorization', t2)
      .send({
        restauranteId: r.body.id,
        itens: [{ itemId: item.body.id, quantidade: 2 }],
        formaPagamento: 'dinheiro',
        usarEnderecoSalvo: true,
      })
      .expect(201);
    expect(novo.body).toMatchObject({
      nomeCliente: 'Marina Souza Alves',
      enderecoEntrega: expect.stringContaining('R. Sete de Setembro, 100'),
      complementoEntrega: 'Apto 303',
    });
    expect((await http().get(`/pedidos/${novo.body.id}`).set('Authorization', t2)).body.codigoEntrega).toBeTruthy();
    const completo = (
      await http()
        .get('/auth/eu')
        .set('Authorization', await entrar('27966660061'))
    ).body;
    expect(completo).toMatchObject({
      nome: 'Marina Souza Alves',
      endereco: 'R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300',
    });

    // Contas protegidas exigem o código ou a senha.
    await http().post('/auth/telefone').send({ telefone: '27955550061' }).expect(409);
    await http().post('/auth/telefone').send({ telefone: '27999990000' }).expect(409);
  });
});
