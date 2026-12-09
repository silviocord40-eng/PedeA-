import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Cada teste sobe a API com um PostgreSQL embutido em memória.
    env: {
      DATABASE_URL: 'pglite:memoria',
      JWT_SECRET: 'segredo-dos-testes',
      ADMIN_TELEFONES: '+5527999990000',
    },
  },
});
