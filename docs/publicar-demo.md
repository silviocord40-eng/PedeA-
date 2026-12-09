# Publicar a demonstração online (Render)

Com isto o PedeAí fica num endereço da internet (ex.: `https://pedeai.onrender.com`), e qualquer pessoa abre pelo celular ou pelo computador, sem instalar nada.

## Passo a passo (uma vez)

1. Crie uma conta em https://render.com usando **"Sign up with GitHub"** (a mesma conta onde está o repositório PedeA-).
2. No painel do Render, clique em **New** e depois em **Blueprint**.
3. Escolha o repositório **PedeA-**. Se ele não aparecer, clique em "Configure GitHub" e libere o acesso a esse repositório.
4. O Render lê o arquivo `render.yaml` e mostra o que vai criar: o serviço **pedeai** e o banco **pedeai-db**.
5. No campo **ADMIN_TELEFONES**, coloque o seu celular no formato `+5527999999999`. É ele que entra como administrador.
6. Clique em **Apply**. A primeira publicação leva uns 10 minutos.
7. Quando aparecer "Live", abra o endereço mostrado no topo da página do serviço **pedeai**.

Depois disso, cada mudança mesclada no GitHub é publicada sozinha.

## Como usar

- **Cadastre-se:** nome, celular e senha. Na demonstração não enviamos SMS: o código de validação aparece na tela e já vem preenchido. Depois, entre com o celular e a senha.
- **Administração:** entrando com o celular de `ADMIN_TELEFONES`, aparece o botão "Administração" para aprovar os restaurantes.
- **Restaurante:** "Meu restaurante" → cadastrar → (admin aprova) → abrir a loja, montar o cardápio, mesas, entregadores e métricas.
- **Entregador:** o restaurante cadastra o celular do entregador; ele entra com esse número e toca em "Sou entregador".

## Limites do plano grátis

- O serviço "dorme" depois de 15 minutos sem uso. A primeira abertura depois disso demora cerca de 1 minuto.
- O banco grátis expira 30 dias depois de criado e tem 1 GB. Para continuar, é só mudar para um plano pago no próprio Render.
- Pagamentos continuam simulados, e o login usa o código na tela (modo demonstração). Para clientes reais, desligue `MODO_DEMO` quando o SMS de verdade estiver ligado.

Fonte dos limites: https://render.com/docs/free
