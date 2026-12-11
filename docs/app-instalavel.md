# Como gerar o app instalável (Android e iPhone)

O app já está pronto para virar um aplicativo de loja. Os passos abaixo são feitos **uma vez** pelo dono das contas.

## 1. Conta no Expo (grátis)

1. Crie a conta em https://expo.dev/signup.
2. No computador, dentro da pasta `apps/app`:
   ```bash
   npm install -g eas-cli
   eas login
   eas init        # liga o projeto à sua conta e preenche o "projectId" no app.json
   ```

## 2. Versão de teste no Android (APK)

```bash
eas build --profile preview --platform android
```

Ao terminar, o Expo mostra um link. Abra no celular Android para instalar. Antes, troque em `eas.json` o endereço `EXPO_PUBLIC_API_URL` pelo endereço real da API.

## 3. Notificações push

- **Android:** o Expo pede uma chave do Firebase Cloud Messaging (FCM v1). Crie um projeto em https://console.firebase.google.com, gere a chave da conta de serviço e envie com `eas credentials`. Guia: https://docs.expo.dev/push-notifications/fcm-credentials/
- **iPhone:** o EAS cria a chave de notificações (APNs) sozinho durante o `eas build`, com a conta Apple Developer.
- **Na API:** defina `PUSH=expo`. Sem isso, as notificações só aparecem no terminal da API.

## 4. Publicar nas lojas

| Loja | Conta necessária | Comando |
|---|---|---|
| Google Play | Google Play Console (taxa única) | `eas build --profile production --platform android` e `eas submit -p android` |
| App Store | Apple Developer Program (anuidade) | `eas build --profile production --platform ios` e `eas submit -p ios` |

Confira os valores atuais das contas no site de cada loja antes de assinar.

## O que funciona em cada versão

| Recurso | Navegador | App instalado |
|---|---|---|
| Pedidos, painel, mesas, métricas | Sim | Sim |
| Posição do entregador no mapa | Sim, com a página aberta | Sim, com o app aberto |
| Notificação de entrega nova / pedido novo | Só com a página aberta | Sim, mesmo com o app fechado |
| Aviso de mudança no pedido para o cliente | Só com a página do pedido (ou da mesa) aberta | Sim, mesmo com o app fechado (na mesa, só com a página aberta) |

A posição do entregador é enviada enquanto o app dele está aberto na tela de entregas. O envio com o app em segundo plano fica para a próxima versão.

## Quem recebe cada notificação

| Acontecimento | Quem é avisado |
|---|---|
| Pedido novo de delivery ou retirada (pago pelo app ou para pagar na entrega) | O dono e todos os profissionais habilitados cuja função tem acesso a **Pedidos** |
| Pedido novo feito na mesa pelo QR Code | Os mesmos, com o número da mesa e o nome de quem pediu |
| Mesa pede para fechar a comanda | O dono e quem tem acesso ao **Caixa** |
| Pagamento confirmado, pedido aceito, em preparo, pronto, saiu para entrega, entregue, recusado ou cancelado pela loja | O cliente do delivery ou da retirada |
| Pedido da mesa pronto ou servido | O cliente da mesa, enquanto a página da mesa estiver aberta (ele não tem conta, então não recebe push) |
| Saiu para entrega | O entregador escolhido |

No navegador, o painel do restaurante toca um alerta sonoro, mostra a notificação do sistema (depois de tocar em **Ativar avisos**) e deixa um aviso laranja no topo de qualquer tela até alguém aceitar o pedido.
