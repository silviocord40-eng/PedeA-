# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

Nest has first-party packages for databases (`@nestjs/drizzle`), WebSockets, configuration, auth, queues and more: check https://docs.nestjs.com/llms.txt before adding another library.

## Neste projeto

- `src/main.ts` cria o app e escuta em `PORT` (3000 por padrão).
- `src/db/schema.ts` é o esquema do banco (Drizzle + PostgreSQL). Migrações: `pnpm db:generate`.
- Regras de negócio puras (status do pedido, assinatura) ficam em `packages/shared`, não aqui.
- Testes unitários ficam ao lado do código (`*.spec.ts`); o e2e fica em `test/`.
