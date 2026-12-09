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

Para a API usar o banco, copie `apps/api/.env.example` para `apps/api/.env`, ajuste `DATABASE_URL` e rode `pnpm --filter api db:migrate`.
