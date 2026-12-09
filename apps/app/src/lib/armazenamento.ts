import * as SecureStore from 'expo-secure-store';

/** No celular, o token fica no armazenamento seguro do sistema (Keychain / Keystore). */
export const armazenamento = {
  ler: (chave: string) => SecureStore.getItemAsync(chave),
  gravar: (chave: string, valor: string) => SecureStore.setItemAsync(chave, valor),
  apagar: (chave: string) => SecureStore.deleteItemAsync(chave),
};
