/** Mapa do Google com o endereço digitado, para o cliente conferir se está no lugar certo. */
export function MapaEndereco({ endereco }: { endereco: string }) {
  return (
    <iframe
      title="Mapa do endereço de entrega"
      src={`https://maps.google.com/maps?q=${encodeURIComponent(endereco)}&z=16&output=embed`}
      style={{ width: '100%', height: 200, border: 0, borderRadius: 12 }}
      loading="lazy"
    />
  );
}
