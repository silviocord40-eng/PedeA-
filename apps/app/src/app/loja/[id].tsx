import { useLocalSearchParams } from 'expo-router';

import { PaginaLoja } from '@/components/pagina-loja';

export default function LojaTela() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PaginaLoja caminho={`/lojas/${id}/cardapio`} />;
}
