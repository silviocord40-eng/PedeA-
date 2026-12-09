/** Na web, o token fica no localStorage do navegador. */
export const armazenamento = {
  ler: async (chave: string) => (typeof localStorage === 'undefined' ? null : localStorage.getItem(chave)),
  gravar: async (chave: string, valor: string) => {
    if (typeof localStorage !== 'undefined') localStorage.setItem(chave, valor);
  },
  apagar: async (chave: string) => {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(chave);
  },
};
