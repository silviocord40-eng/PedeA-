import { Linking } from 'react-native';

/** Abre o Google Maps (app ou site) com a rota até o endereço. */
export function abrirMapa(endereco: string) {
  const destino = /vila velha/i.test(endereco) ? endereco : `${endereco}, Vila Velha - ES`;
  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destino)}`,
  );
}
