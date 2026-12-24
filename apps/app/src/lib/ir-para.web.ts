/**
 * Sai do app para uma página de fora, como a de pagamento, na mesma aba. `voltarPara` é a tela que abre se a pessoa
 * usar o botão voltar do navegador.
 */
export const irPara = (url: string, voltarPara?: string): void => {
  if (voltarPara) window.history.replaceState(null, '', voltarPara);
  window.location.assign(url);
};
