import { Linking, Platform } from 'react-native';

import { API_URL } from '@/lib/api';

/**
 * Abre um endereço da API numa aba nova (web) ou no navegador do celular.
 * Serve para o cardápio impresso e o PDF do cardápio, que a API monta.
 */
export function abrirDaApi(caminho: string) {
  const url = `${API_URL}${caminho}`;
  if (Platform.OS === 'web') {
    window.open(url, '_blank', 'noopener');
    return Promise.resolve();
  }
  return Linking.openURL(url);
}
