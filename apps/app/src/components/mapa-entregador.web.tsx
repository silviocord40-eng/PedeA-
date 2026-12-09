import { urlDoMapa } from './mapa-url';

/** Mapa (OpenStreetMap) com a posição do entregador. */
export function MapaEntregador({ latitude, longitude }: { latitude: number; longitude: number }) {
  return (
    <iframe
      title="Mapa com a posição do entregador"
      src={urlDoMapa(latitude, longitude)}
      style={{ width: '100%', height: 240, border: 0, borderRadius: 12 }}
    />
  );
}
