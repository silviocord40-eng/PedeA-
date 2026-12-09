import { Linking } from 'react-native';

export interface Ponto {
  latitude?: number | null;
  longitude?: number | null;
}

/** Ponto exato, quando o cliente escolheu no mapa; senão, o endereço escrito. */
function destino(endereco: string, ponto?: Ponto) {
  if (ponto?.latitude != null && ponto?.longitude != null) return `${ponto.latitude},${ponto.longitude}`;
  return comCidade(endereco);
}

/** Abre o Google Maps (app ou site) com a rota até o endereço. */
export function abrirMapa(endereco: string, ponto?: Ponto) {
  return Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(destino(endereco, ponto))}`,
  );
}

/** Abre o endereço no Google Maps, só para conferir onde fica. */
export function verNoMapa(endereco: string, ponto?: Ponto) {
  return Linking.openURL(
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destino(endereco, ponto))}`,
  );
}

/** Texto para o mapa embutido: o ponto exato ou o endereço. */
export function consultaDoMapa(endereco: string, ponto?: Ponto) {
  return destino(endereco, ponto);
}

/** Abre a ligação para o celular. */
export function ligar(telefone: string) {
  return Linking.openURL(`tel:${telefone}`);
}

/** Pedidos novos já vêm com a cidade da loja; os antigos eram todos de Vila Velha. */
function comCidade(endereco: string) {
  return / - [A-Z]{2}(, \d{5}-?\d{3})?$/.test(endereco.trim()) ? endereco : `${endereco}, Vila Velha - ES`;
}
