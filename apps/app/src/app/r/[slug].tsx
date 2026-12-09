import { useLocalSearchParams } from 'expo-router';

import { PaginaLoja } from '@/components/pagina-loja';

/** Link de pedidos que o restaurante divulga no WhatsApp e no Instagram. */
export default function LinkDoRestaurante() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <PaginaLoja caminho={`/lojas/link/${encodeURIComponent(slug)}`} />;
}
