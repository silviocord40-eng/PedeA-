import { Linking } from 'react-native';

/** Abre o Google Maps (app ou site) com a rota até o endereço. */
export function abrirMapa(endereco: string) {
  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(comCidade(endereco))}`,
  );
}

/** Abre o endereço no Google Maps, só para conferir onde fica. */
export function verNoMapa(endereco: string) {
  return Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(comCidade(endereco))}`);
}

/** Pedidos novos já vêm com a cidade da loja; os antigos eram todos de Vila Velha. */
function comCidade(endereco: string) {
  return / - [A-Z]{2}$/.test(endereco.trim()) ? endereco : `${endereco}, Vila Velha - ES`;
}
