import { lerConfig } from './config.js';

describe('ADMIN_TELEFONES', () => {
  it('aceita o celular em vários formatos e ignora o que não é celular', () => {
    const c = lerConfig({
      DATABASE_URL: 'pglite:memoria',
      JWT_SECRET: 'x'.repeat(40),
      ADMIN_TELEFONES: '+5527999990000, 27988887777; (27) 97777-6666, 123',
    });
    expect(c.adminTelefones).toEqual(['+5527999990000', '+5527988887777', '+5527977776666']);
  });
});
