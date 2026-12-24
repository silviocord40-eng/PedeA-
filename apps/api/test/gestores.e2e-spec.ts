import { type Api, subirApi } from './apoio.js';

describe('gestores da administração', () => {
  let api: Api;
  beforeEach(async () => {
    api = await subirApi();
  });
  afterEach(() => api.app.close());

  it('o gestor só consulta, e perde o acesso na hora em que o administrador tira', async () => {
    const { http, entrar, comSenha, montarLoja } = api;
    const loja = await montarLoja();
    const criar = (telefone: string, quem = loja.admin) =>
      http().post('/admin/gestores').set('Authorization', quem).send({ nome: 'Gabi Lima', telefone, senha: 'segredo1' });
    await criar('27988880001', loja.dono).expect(403);
    await criar('27955550061').expect(409); // celular do dono de restaurante
    await criar('27999990000').expect(409); // administrador
    const g = await criar('27988880001').expect(201);
    expect(g.body).toMatchObject({ nome: 'Gabi Lima', telefone: '+5527988880001', habilitado: true });
    expect(g.body).not.toHaveProperty('senhaHash');
    await criar('27988880001').expect(409);

    const gestor = await comSenha('27988880001', 'segredo1');
    const painel = () => http().get('/admin/painel').set('Authorization', gestor);
    await painel().expect(200);
    await http().get('/admin/restaurantes').set('Authorization', gestor).expect(200);
    // Não altera nada nem vê a lista de gestores.
    await http().post(`/admin/restaurantes/${loja.lojaId}/recusar`).set('Authorization', gestor).expect(403);
    await http().get('/admin/gestores').set('Authorization', gestor).expect(403);
    await criar('27988880002', gestor).expect(403);
    await http()
      .post('/restaurantes')
      .set('Authorization', gestor)
      .send({ nome: 'Outra Loja', cnpj: '11.444.777/0001-61', telefone: '27988880001', endereco: 'Rua B, 2' })
      .expect(403);

    const url = `/admin/gestores/${g.body.id}`;
    await http().patch(url).set('Authorization', loja.admin).send({ habilitado: false }).expect(200);
    await painel().expect(403);
    await http().patch(url).set('Authorization', loja.admin).send({ habilitado: true, senha: 'segredo2' }).expect(200);
    await painel().expect(200);
    await comSenha('27988880001', 'segredo2');
    await http().delete(url).set('Authorization', loja.admin).expect(204);
    await painel().expect(403);
    expect((await http().get('/admin/gestores').set('Authorization', loja.admin).expect(200)).body).toEqual([]);
    // Continua cliente do PedeAí com o mesmo celular.
    await entrar('27988880001', 'Gabi Lima');
  });
});
