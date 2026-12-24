import { Linking } from 'react-native';

/** Abre uma página de fora, como a de pagamento. No celular, no navegador. */
export const irPara = (url: string, _voltarPara?: string): void => {
  void Linking.openURL(url);
};
