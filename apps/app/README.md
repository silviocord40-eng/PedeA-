# App PedeAí

App em React Native + Expo (Expo Router) para iOS, Android e web.

## Telas

| Rota | Tela |
| --- | --- |
| `/` | Início: entrar, ou atalhos de quem já está logado |
| `/entrar` | Login com o celular: código por SMS e nome no primeiro acesso |
| `/restaurante` | Painel do restaurante: situação do cadastro e da assinatura |
| `/restaurante/cadastro` | Cadastro do restaurante (nome, CNPJ, celular, endereço) |
| `/restaurante/cardapio` | Cardápio por categoria, com botão para pausar item esgotado |
| `/restaurante/item` | Criar ou editar item (preço, categoria, foto) e seus grupos de adicionais |

O token fica no armazenamento seguro do celular (`expo-secure-store`) e no `localStorage` na web.

## Rodar

Com a API rodando (`pnpm api` na raiz):

```bash
pnpm web     # versão web em http://localhost:8081
pnpm start   # celular, pelo Expo Go
pnpm typecheck
```

No celular, crie `apps/app/.env` com `EXPO_PUBLIC_API_URL` apontando para o IP do computador (veja `.env.example`).
