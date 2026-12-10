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

describe('documentação do restaurante', () => {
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
      .send({
        telefone: celular,
        codigo: sms.ultimo.get(`+55${celular}`),
        nome,
      })
      .expect(200);
    return `Bearer ${res.body.token}`;
  }

  async function restaurante(dono: string, cnpj: string, telefone: string) {
    await http()
      .post('/restaurantes')
      .set('Authorization', dono)
      .send({ nome: 'Guloso', cnpj, telefone, endereco: 'Rua A, 1' })
      .expect(201);
  }

  it('envia com nome, lista, renomeia, baixa e exclui', async () => {
    const dono = await entrar('27955550071', 'Dono');
    await restaurante(dono, '11.222.333/0001-81', '27955550071');
    const conteudo = Buffer.from('%PDF-1.4 alvará');

    const d = await http()
      .post('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .field('nome', 'Alvará de funcionamento')
      .attach('arquivo', conteudo, {
        filename: 'Alvará 2026.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(d.body).toMatchObject({
      nome: 'Alvará de funcionamento',
      nomeArquivo: 'Alvará 2026.pdf',
      tipo: 'application/pdf',
      tamanho: conteudo.length,
    });

    // Sem nome: vale o nome do arquivo, sem a extensão.
    const semNome = await http()
      .post('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .attach('arquivo', Buffer.from('a;b'), 'contas.csv')
      .expect(201);
    expect(semNome.body.nome).toBe('contas');

    const lista = await http()
      .get('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .expect(200);
    expect(lista.body.map((x: { nome: string }) => x.nome).sort()).toEqual([
      'Alvará de funcionamento',
      'contas',
    ]);
    expect(lista.body[0].dados).toBeUndefined();

    const renomeado = await http()
      .patch(`/restaurantes/meu/documentos/${d.body.id}`)
      .set('Authorization', dono)
      .send({ nome: 'Alvará 2026' })
      .expect(200);
    expect(renomeado.body.nome).toBe('Alvará 2026');

    const link = await http()
      .post(`/restaurantes/meu/documentos/${d.body.id}/link`)
      .set('Authorization', dono)
      .expect(200);
    expect(link.body.url).toMatch(/^\/documentos\/.+/);
    const arquivo = await http().get(link.body.url).buffer(true).expect(200);
    expect(arquivo.headers['content-type']).toContain('application/pdf');
    expect(arquivo.headers['content-disposition']).toContain(
      `filename*=UTF-8''${encodeURIComponent('Alvará 2026.pdf')}`,
    );
    expect(Buffer.from(arquivo.body).equals(conteudo)).toBe(true);

    await http().get('/documentos/chave-falsa').expect(404);

    // Para ver na tela: PDF abre no navegador (inline) em vez de baixar.
    const ver = await http()
      .post(`/restaurantes/meu/documentos/${d.body.id}/link`)
      .set('Authorization', dono)
      .send({ ver: true })
      .expect(200);
    const naTela = await http().get(ver.body.url).buffer(true).expect(200);
    expect(naTela.headers['content-disposition']).toMatch(/^inline;/);
    expect(Buffer.from(naTela.body).equals(conteudo)).toBe(true);
    expect(arquivo.headers['content-disposition']).toMatch(/^attachment;/);

    // Um tipo que o navegador não mostra (CSV mostra; ZIP não) continua sendo baixado.
    const zip = await http()
      .post('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .attach('arquivo', Buffer.from('PK'), 'fotos.zip')
      .expect(201);
    const verZip = await http()
      .post(`/restaurantes/meu/documentos/${zip.body.id}/link`)
      .set('Authorization', dono)
      .send({ ver: true })
      .expect(200);
    const zipBaixado = await http()
      .get(verZip.body.url)
      .buffer(true)
      .expect(200);
    expect(zipBaixado.headers['content-disposition']).toMatch(/^attachment;/);
    await http()
      .delete(`/restaurantes/meu/documentos/${zip.body.id}`)
      .set('Authorization', dono)
      .expect(204);

    await http()
      .delete(`/restaurantes/meu/documentos/${d.body.id}`)
      .set('Authorization', dono)
      .expect(204);
    await http().get(link.body.url).expect(404);
    const depois = await http()
      .get('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .expect(200);
    expect(depois.body).toHaveLength(1);
  });

  it('recusa arquivo sem tipo aceito, sem arquivo e grande demais', async () => {
    const dono = await entrar('27955550072', 'Dono');
    await restaurante(dono, '11.444.777/0001-61', '27955550072');
    const enviar = () =>
      http().post('/restaurantes/meu/documentos').set('Authorization', dono);

    const exe = await enviar()
      .attach('arquivo', Buffer.from('MZ'), 'virus.exe')
      .expect(400);
    expect(exe.body.message).toContain('Tipo de arquivo não aceito');
    const vazio = await enviar().field('nome', 'Nada').expect(400);
    expect(vazio.body.message).toBe('Escolha um arquivo para enviar.');
    const grande = await enviar()
      .attach('arquivo', Buffer.alloc(10 * 1024 * 1024 + 1), 'grande.pdf')
      .expect(413);
    expect(grande.body.message).toBe(
      'O arquivo é grande demais (máximo 10 MB).',
    );
  });

  it('cada dono só vê os próprios documentos', async () => {
    const dono = await entrar('27955550073', 'Dono');
    await restaurante(dono, '11.222.333/0001-81', '27955550073');
    const d = await http()
      .post('/restaurantes/meu/documentos')
      .set('Authorization', dono)
      .attach('arquivo', Buffer.from('oi'), 'contrato.txt')
      .expect(201);

    const outro = await entrar('27955550074', 'Outro dono');
    await restaurante(outro, '11.444.777/0001-61', '27955550074');
    const lista = await http()
      .get('/restaurantes/meu/documentos')
      .set('Authorization', outro)
      .expect(200);
    expect(lista.body).toEqual([]);
    await http()
      .post(`/restaurantes/meu/documentos/${d.body.id}/link`)
      .set('Authorization', outro)
      .expect(404);
    await http()
      .delete(`/restaurantes/meu/documentos/${d.body.id}`)
      .set('Authorization', outro)
      .expect(404);

    const semLoja = await entrar('27955550075', 'Sem loja');
    await http()
      .get('/restaurantes/meu/documentos')
      .set('Authorization', semLoja)
      .expect(404);
  });
});
