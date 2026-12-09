import { WebView } from 'react-native-webview';

import { urlDoMapa } from './mapa-url';

/** Mapa (OpenStreetMap) com a posição do entregador. */
export function MapaEntregador({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <WebView
      source={{ uri: urlDoMapa(latitude, longitude) }}
      style={{ height: 240, borderRadius: 12 }}
      scrollEnabled={false}
      accessibilityLabel="Mapa com a posição do entregador"
    />
  );
}
