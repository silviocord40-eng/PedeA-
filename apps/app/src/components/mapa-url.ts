/**
 * Mapa embutido do OpenStreetMap com um marcador na posição.
 * As coordenadas são arredondadas (~10 m) para o mapa não recarregar a cada pequena variação do GPS.
 */
export function urlDoMapa(latitude: number, longitude: number) {
  const lat = Math.round(latitude * 1e4) / 1e4;
  const lng = Math.round(longitude * 1e4) / 1e4;
  const bbox = [lng - 0.008, lat - 0.005, lng + 0.008, lat + 0.005].map((v) => v.toFixed(4)).join(',');
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`;
}

/** Link para abrir a posição no Google Maps. */
export function linkDaPosicao(latitude: number, longitude: number) {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}
