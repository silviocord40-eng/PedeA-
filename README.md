# PedeAí

App de delivery e pedidos na mesa para restaurantes de Vila Velha (ES). Os restaurantes assinam um plano único de R$ 89,00 por mês, com 30 dias de teste grátis, e recebem pedidos de dois jeitos:

- **Delivery:** o cliente paga pelo app (Pix ou cartão) e um entregador da equipe do restaurante leva o pedido.
- **Mesa:** o cliente escaneia o QR Code da mesa, pede pelo celular e paga no caixa ou na maquininha do garçom.

## Estrutura

| Pasta | O que é |
| --- | --- |
| `apps/app` | App em React Native + Expo para iOS, Android e web |
| `apps/api` | API em NestJS, com banco PostgreSQL via Drizzle |
| `packages/shared` | Regras de negócio compartilhadas: status do pedido e assinatura |

## Como rodar

Requisitos: Node 22 ou mais novo e pnpm 10.

```bash
pnpm install
pnpm test        # testes de todos os pacotes
pnpm api         # API em http://localhost:3000
pnpm web         # app no navegador
pnpm app         # app no celular (Expo Go ou build de desenvolvimento)
```

A API funciona sem instalar nada além do Node: por padrão ela usa um PostgreSQL embutido (PGlite), salvo em `apps/api/.pglite`, e aplica as migrações sozinha. Para usar um PostgreSQL de verdade, copie `apps/api/.env.example` para `apps/api/.env` e ajuste `DATABASE_URL`.

Enquanto não houver provedor de SMS, o código de login aparece no terminal da API.

## API

| Rota | Quem usa | O que faz |
| --- | --- | --- |
| `POST /auth/codigo` | Todos | Envia um código de 6 dígitos por SMS para o celular |
| `POST /auth/entrar` | Todos | Confere o código e devolve o token; no primeiro acesso, pede o nome |
| `GET /auth/eu` | Logado | Dados do usuário |
| `POST /restaurantes` | Logado | Cadastra o restaurante (fica pendente) |
| `GET /restaurantes/meu` | Dono | Restaurante e situação da assinatura |
| `GET /admin/restaurantes` | Admin | Lista restaurantes, com filtro `?situacao=pendente` |
| `POST /admin/restaurantes/:id/aprovar` | Admin | Aprova e começa o teste grátis de 30 dias |
| `POST /admin/restaurantes/:id/recusar` | Admin | Recusa o cadastro |
| `GET /restaurantes/meu/cardapio` | Dono | Cardápio completo, com itens pausados |
| `POST/PATCH/DELETE /restaurantes/meu/categorias[/:id]` | Dono | Categorias do cardápio |
| `POST/PATCH/DELETE /restaurantes/meu/itens[/:id]` | Dono | Itens; `{"disponivel": false}` pausa um item |
| `POST /restaurantes/meu/itens/:id/grupos` | Dono | Cria um grupo de adicionais com suas opções |
| `PUT/DELETE /restaurantes/meu/grupos/:id` | Dono | Substitui ou apaga um grupo de adicionais |
| `GET /lojas/:id/cardapio` | Público | Cardápio que o cliente vê: só loja aprovada e em dia, só itens disponíveis |

O token vai no cabeçalho `Authorization: Bearer <token>`. Admins são os celulares listados em `ADMIN_TELEFONES`.
