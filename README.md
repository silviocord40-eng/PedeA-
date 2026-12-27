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

Enquanto não houver provedor de SMS, o código de login aparece no terminal da API. Sem as chaves do Mercado Pago, os pagamentos são simulados: nada é cobrado, e `POST /pagamentos/simulado/:id/confirmar` faz o papel do cliente pagando.

## Pagamento pelo app

O cliente paga o delivery ou a retirada com Pix ou cartão pelo app, e o dinheiro cai direto na conta do [Mercado Pago](https://www.mercadopago.com.br/developers) do restaurante. O PedeAí não fica com nada do pedido; só a taxa do Mercado Pago é descontada. É a mesma estrutura do Agendar:

1. O dono abre **Minha loja > Pagamentos**, toca em **Conectar Mercado Pago** e autoriza a conta da loja (OAuth). Os tokens ficam cifrados com uma chave tirada do `JWT_SECRET` e são renovados sozinhos: se o `JWT_SECRET` mudar, as lojas precisam conectar de novo.
2. No pedido, o cliente vai para a página de pagamento do Mercado Pago (Checkout Pro) e escolhe Pix ou cartão. A página vale 1 hora; o pedido que ninguém pagou é cancelado.
3. O Mercado Pago avisa pelo webhook, e o pedido vai para o restaurante. O aviso nunca é tratado como prova: a API sempre relê o pagamento com o token da loja. Se o aviso não chegar, a tela do cliente e uma conferência a cada minuto acham o pagamento.
4. Cancelar depois de pago devolve o dinheiro, saindo do saldo da loja no Mercado Pago. Sem saldo, a devolução fica pendente, aparece em Minha loja > Pagamentos e é tentada de novo a cada 6 horas. Pagamento em dobro, com valor errado ou depois do cancelamento volta sozinho.
5. Loja sem conta conectada só aceita pagamento na entrega ou na retirada. As formas começam desmarcadas, e o dono marca as que quer: pelo app, na entrega ou as duas. Sem nenhuma marcada, a loja não recebe pedidos de entrega e retirada, e o painel avisa o dono.

Para ligar:

1. Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação do PedeAí (separada da do Agendar, porque cada aplicação tem um endereço de aviso só) com o produto Checkout Pro.
2. Na aplicação, cadastre a URL de redirecionamento `https://<seu-endereço>/restaurante/mercado-pago`, exatamente assim.
3. Em Webhooks, cadastre `https://<seu-endereço>/api/pagamentos/mercado-pago/webhook` (sem o `/api` rodando localmente) e marque o evento **Pagamentos**.
4. Configure `MERCADO_PAGO_CLIENT_ID` e `MERCADO_PAGO_CLIENT_SECRET`. O `APP_URL` precisa ser o endereço público do app. Para testar sem cobrar, use `MERCADO_PAGO_TEST_MODE=true` e contas de teste.

Pedidos cobrados pelo Asaas, usado antes: enquanto `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` e `ASAAS_AMBIENTE` estiverem configurados, a API ainda recebe os avisos e faz os estornos deles. Lojas que tinham conta no Asaas precisam conectar o Mercado Pago; até lá, recebem na entrega.

## Nota fiscal

Em **Minha loja > Nota fiscal**, o dono escolhe **Sem fiscal** (o padrão: nada é emitido, e a comanda não vale como nota) ou **Com fiscal**. Com fiscal, a loja contrata a [Focus NFe](https://doc.focusnfe.com.br/) por conta própria, cola a chave de acesso e preenche os códigos de imposto com o contador. A chave fica cifrada, como os tokens do Mercado Pago.

- **Quando sai:** ao fechar a comanda no caixa. O pedido pago pelo app emite quando fica pronto, antes de sair da loja. A mesa fechada de uma vez vira uma nota só.
- **Fila:** o caixa não espera a Sefaz. Sem resposta do emissor, a API tenta de novo sozinha e, antes de reenviar, pergunta se a nota já existe, para não emitir duas vezes.
- **Entrega:** a Sefaz exige o CPF e o endereço do cliente. O carrinho pede o CPF; se faltar parte do endereço, o caixa completa na comanda.
- **Cancelamento:** cancelar o pedido ou reabrir a comanda cancela a nota. A NFC-e só aceita isso por 30 minutos; depois, o caixa vê o aviso para falar com o contador.
- **Limites:** só Simples Nacional e MEI (CSOSN 102, 103, 300, 400 e 500). Brindes de fidelidade não entram na nota.

`FOCUS_NFE_AMBIENTE` vazio emite só notas de teste (homologação), sem valor fiscal. Antes de usar `producao`: testar com a chave de homologação de uma loja real, validar as notas com um contador e incluir os campos novos do Simples Nacional (NT 2026.005, previstos para 01/03/2027).

## API

| Rota | Quem usa | O que faz |
| --- | --- | --- |
| `POST /auth/codigo` | Todos | Envia um código de 6 dígitos por SMS para o celular |
| `POST /auth/cadastrar` | Todos | Cadastre-se: nome, celular, senha e o código recebido por SMS |
| `POST /auth/login` | Todos | Entra com celular e senha (trava 15 min após 5 erros na conta, ou 30 erros da mesma internet) |
| `POST /auth/redefinir-senha` | Todos | Esqueci minha senha: código por SMS e nova senha |
| `POST /auth/entrar` | Todos | Entrar só com o código (contas antigas); no primeiro acesso, pede o nome |
| `GET /auth/eu` | Logado | Dados do usuário |
| `POST /auth/trocar-senha` | Logado | Trocar senha: `senhaAtual` e `novaSenha` (trava 15 min após 5 erros); conta sem senha cria a primeira |
| `DELETE /auth/eu` | Cliente | Exclui a própria conta (`senha`, se tiver): apaga os dados pessoais, inclusive dos pedidos; os valores ficam nos números da loja. Recusa com pedido em andamento |
| `POST /restaurantes` | Logado | Cadastra o restaurante (fica pendente) |
| `GET /restaurantes/meu` | Dono | Restaurante e situação da assinatura |
| `GET /admin/restaurantes` | Admin | Lista restaurantes, com filtro `?situacao=pendente` |
| `POST /admin/restaurantes/:id/aprovar` | Admin | Aprova e começa o teste grátis de 30 dias |
| `POST /admin/restaurantes/:id/recusar` | Admin | Recusa o cadastro |
| `GET/POST /admin/gestores` e `PATCH/DELETE /admin/gestores/:id` | Admin | Gestores: entram com celular e senha e só consultam `GET /admin/painel` e `GET /admin/restaurantes`. `{"habilitado": false}` tira o acesso na hora |
| `GET /restaurantes/meu/cardapio` | Dono | Cardápio completo, com itens pausados |
| `POST/PATCH/DELETE /restaurantes/meu/categorias[/:id]` | Dono | Categorias do cardápio |
| `POST/PATCH/DELETE /restaurantes/meu/itens[/:id]` | Dono | Itens; `{"disponivel": false}` pausa um item |
| `POST /restaurantes/meu/itens/:id/grupos` | Dono | Cria um grupo de adicionais com suas opções |
| `PATCH /restaurantes/meu/itens/:id` com `{"estoque": 24, "estoqueMinimo": 6}` | Cardápio | Controle de estoque do produto (opcional; `null` desliga). Cada pedido baixa, cancelar ou excluir devolve, e no zero o item some do cardápio |
| `POST /restaurantes/meu/itens/:id/estoque` | Cardápio | Chegou mercadoria: soma `quantidade` ao estoque |
| `PUT/DELETE /restaurantes/meu/grupos/:id` | Dono | Substitui ou apaga um grupo de adicionais |
| `PATCH /restaurantes/meu` | Dono | Abrir/fechar a loja, WhatsApp da loja (`whatsapp`, para o botão fixo do cardápio), aceitar delivery, taxa de entrega (fixa ou por distância: `local`, `taxaPorKmCentavos`, `distanciaInclusaMetros`, `raioEntregaMetros`; entrega grátis a partir de um valor com `entregaGratisAcimaCentavos`) |
| `PATCH /restaurantes/meu` com `{"atendeBalcao": true}` | Dono | Balcão e delivery: desliga as mesas e libera a venda no balcão |
| `POST /restaurantes/meu/balcao/pedidos` | Mesas ou Caixa | Venda no balcão, sem mesa: abre a comanda para o caixa e vai para a cozinha; com `"entregue": true`, o cliente já levou |
| `PATCH /restaurantes/meu` com `{"atendeMesas": false}` | Dono | Somente delivery: as mesas saem do painel e o QR Code delas não recebe pedidos (`true` volta a atender nas mesas). Recusa com conta de mesa aberta |
| `GET /lojas` | Público | Lojas aprovadas e em dia, abertas primeiro |
| `GET /lojas/:id/cardapio` | Público | Cardápio que o cliente vê: só loja aprovada e em dia, só itens disponíveis |
| `GET /lojas/:id/taxa-entrega?latitude=&longitude=` | Público | Taxa de entrega até o ponto do cliente, pela distância da loja (409 fora da área de entrega) |

| `POST /pedidos` | Cliente | Pedido de delivery: o preço é calculado no servidor e a cobrança Pix/cartão é criada |
| `GET /pedidos`, `GET /pedidos/:id` | Cliente | Meus pedidos; o detalhe mostra o código de entrega e o histórico |
| `POST /pedidos/:id/cancelar` | Cliente | Cancela enquanto não pagou |
| `GET /restaurantes/meu/pedidos` | Dono | Painel: pedidos em andamento (`?todos=sim` para o histórico; `?dia=hoje` ou `?dia=AAAA-MM-DD` para todos os do dia, e hoje inclui os de dias anteriores que ainda não terminaram) |
| `POST /restaurantes/meu/pedidos/:id/status` | Dono | Aceitar, recusar, em preparo, pronto, saiu para entrega (com `entregadorId`), entregue (com `codigoEntrega`), servido ou cancelar (com estorno automático). Recusar e cancelar exigem `motivo` |
| `GET /restaurantes/meu/pedidos` (painel da cozinha) | Cozinha | Cada pedido traz `mesaNumero` e `statusDesde` (desde quando está no status atual). O painel da cozinha mostra só os pedidos a produzir (`aceito`) e em produção (`em_preparo`). Quem tem só o acesso "Painel da cozinha" muda o status apenas para `em_preparo` e `pronto` |
| `DELETE /restaurantes/meu/pedidos/:id` | Dono ou acesso "Excluir pedidos" | Exclui de vez o pedido e a comanda dele, com `motivo` obrigatório (pedido pago pelo app precisa ser cancelado antes, para estornar) |
| `GET /restaurantes/meu/pedidos/cancelados?dias=30` | Dono | Pedidos recusados, cancelados e excluídos, com motivo, quem fez e quando |
| `GET/POST/PATCH/DELETE /restaurantes/meu/entregadores` | Dono | Entregadores da loja: nome, telefone, marca e modelo da moto |
| `GET/POST/PATCH/DELETE /restaurantes/meu/documentos[/:id]` | Dono | Documentação: lista, envia (multipart, campo `arquivo` até 10 MB e `nome`), renomeia e exclui arquivos |
| `POST /restaurantes/meu/documentos/:id/link`, `GET /documentos/:chave` | Dono | Link de download que vale 5 minutos, sem login (para abrir no navegador do celular) |
| `GET /restaurantes/meu/metricas?de=AAAA-MM-DD&ate=AAAA-MM-DD&modo=todos\|delivery\|retirada\|mesa\|balcao` | Dono | Faturamento, pedidos, ticket médio, cancelados, vendas por dia e por horário, ranking de produtos (quantidade, faturamento, lucro e margem), por tipo de pedido e forma de pagamento |
| `PATCH /restaurantes/meu/itens/:id` com `{"fidelidadeMeta": 10}` | Dono | Programa de fidelidade: a cada 10 unidades compradas do produto, 1 grátis (`null` tira do programa) |
| `GET /restaurantes/meu/fidelidade` | Dono | Produtos no programa, clientes participando e brindes a usar e entregues |
| `GET /lojas/:id/fidelidade` | Cliente | Quanto falta para o próximo brinde em cada produto da loja |
| `GET /fidelidade` | Cliente | Minha fidelidade: os programas de todas as lojas, com consumido, falta e prêmios ganhos |
| `POST /pedidos` com `usarBrindes: [itemId]` | Cliente | Usa o brinde só nos produtos escolhidos (`[]` guarda para depois; sem o campo, usa todos) |
| `GET /entregador/entregas` | Entregador | Entregas em rota com o entregador (entra com o celular cadastrado pelo restaurante) |
| `POST /entregador/entregas/:id/entregue` | Entregador | Confirma a entrega com o código que o cliente vê no app |
| `POST /entregador/localizacao` | Entregador | Posição do celular durante a entrega (o cliente vê no mapa com o pedido em rota) |
| `POST /dispositivos`, `DELETE /dispositivos/:token` | Logado | Registra o celular para notificações push |
| `POST /imagens` | Logado | Envia uma foto (JPG, PNG ou WebP até 1 MB, em base64); devolve `/imagens/<id>` |
| `GET /imagens/:id` | Público | Mostra a foto (logomarca, foto da loja, produto, entregador) |
| `GET/POST/DELETE /restaurantes/meu/mesas` | Dono | Mesas com link do QR Code e conta aberta |
| `GET/POST/PATCH/DELETE /restaurantes/meu/funcionarios` | Dono | Equipe com cargo, foto e comissão do garçom (em %) e salário (`salarioCentavos`, só o dono vê), que entra sozinho nas despesas fixas |
| `POST /restaurantes/meu/funcionarios/:id/bloqueios` e `DELETE …/bloqueios/:bloqueioId` | Dono | Horários em que o profissional não está disponível: um período (`inicio`, `fim`) ou toda semana (`dias`, `de`, `ate`), com motivo. Bloqueado, ele não é escolhido nos pedidos nem recebe os avisos da equipe, mas ainda entra no painel |
| `PATCH /restaurantes/meu/mesas/:id` | Dono | Garçom padrão da mesa (`garcomId`) |
| `POST /restaurantes/meu/pedidos/:id/garcom` | Dono | Troca o garçom de um pedido de mesa |
| `POST /restaurantes/meu/mesas/:id/fechar-conta` | Dono | Fecha a conta depois do pagamento no caixa ou na maquininha (opcional `{"forma": "debito"}` registra a forma nas comandas) |
| `GET /restaurantes/meu/comandas?dia=AAAA-MM-DD` | Caixa | Comandas do dia (cada pedido ganha uma, numerada por dia), as abertas de dias anteriores e o resumo do caixa por forma de pagamento |
| `POST /restaurantes/meu/comandas/:id/fechar` | Caixa | Fecha a comanda: `forma` (dinheiro, debito, credito, pix) e, no dinheiro, `recebidoCentavos` para o troco; pago pelo app fecha como `app`. A última comanda paga de uma mesa libera a mesa |
| `POST /restaurantes/meu/comandas/:id/reabrir` | Caixa | Desfaz um fechamento feito por engano (não vale se o caixa do turno já foi fechado) |
| `GET /restaurantes/meu/caixa` | Caixa | Caixa aberto agora, com o esperado por forma de pagamento, e os últimos 30 fechamentos |
| `POST /restaurantes/meu/caixa/abrir` | Caixa | Abre o caixa do turno com o fundo de troco (`valorInicialCentavos`); as comandas recebidas hoje sem caixa aberto entram nele |
| `POST /restaurantes/meu/caixa/fechar` | Caixa | Fecha com a contagem: `contado.dinheiro` (obrigatório), `debito`, `credito`, `pix` e `observacao`; guarda o esperado, o contado e a diferença |
| `GET /mesas/:codigo` | Público | Página do QR Code: restaurante, mesa e conta |
| `POST /mesas/:codigo/pedidos` | Público | Pedido feito na mesa, sem login |
| `POST /mesas/:codigo/fechar-comanda` | Público | O cliente pede para fechar a comanda (opcional `forma`: dinheiro, debito, credito, pix); o garçom da mesa (e quem atendeu os pedidos dela) e o caixa recebem notificação na hora. `GET /mesas/:codigo` traz `conta.itens` com tudo o que a mesa consumiu |
| `GET/PATCH /restaurantes/meu/fiscal` | Dono | Nota fiscal: `ativo` (com ou sem fiscal), `chave` da Focus NFe e `padrao` com os códigos de imposto (`ncm`, `cfop`, `csosn`, `cest`, `origem`). A chave nunca volta na resposta |
| `POST /restaurantes/meu/fiscal/notas/:id/corrigir` | Caixa | Tenta emitir de novo a nota recusada, com os dados do cliente que faltavam |
| `POST /pagamentos/simulado/:id/confirmar` | Dev | Simula o pagamento enquanto o gateway real não está ligado |
| `POST /pagamentos/mercado-pago/webhook` | Mercado Pago | Algo mudou num pagamento: a API relê a situação com o token da loja e libera o pedido |
| `POST /pagamentos/asaas/webhook` | Asaas | Só para pedidos antigos, cobrados pelo Asaas (confere o cabeçalho `asaas-access-token`) |
| `PATCH /restaurantes/meu/recebimento` | Dono | Como a loja recebe: `online` (pelo app) e `naEntrega` (na entrega ou retirada). Pelo menos uma fica ligada |
| `GET/DELETE /restaurantes/meu/recebimento` | Dono | Conta do Mercado Pago da loja, formas ligadas e devoluções pendentes; `DELETE` desconecta |
| `POST /restaurantes/meu/recebimento/conectar` e `/concluir` | Dono | Endereço para autorizar a conta (`url`), e a volta do Mercado Pago (`codigo` e `state`) |
| `POST /pedidos` com `cpf` | Cliente | CPF de quem paga pelo app (pedido só no primeiro pagamento; fica salvo) |

O token vai no cabeçalho `Authorization: Bearer <token>`. Admins são os celulares listados em `ADMIN_TELEFONES`.

## Página para restaurantes

A página de divulgação fica em `/para-restaurantes` (arquivos em `apps/app/public/para-restaurantes`). É HTML puro, sem etapa de build própria, e entra no `expo export` junto com o app. Os botões de WhatsApp aparecem quando `EXPO_PUBLIC_WHATSAPP_PEDEAI` está preenchido. Se o preço ou os dias de teste mudarem em `packages/shared`, atualize também os textos dela.

## App instalável e notificações

Veja [docs/app-instalavel.md](docs/app-instalavel.md).

## Demonstração online

Veja [docs/publicar-demo.md](docs/publicar-demo.md).
