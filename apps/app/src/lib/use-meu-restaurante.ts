import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Carrega o restaurante de quem está logado sempre que a tela aparece. */
export function useMeuRestaurante() {
  const { token } = useExigirLogin();
  const [restaurante, setRestaurante] = useState<MeuRestaurante | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<MeuRestaurante>('/restaurantes/meu', { token })
        .then(setRestaurante)
        .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    }, [token]),
  );
  const aoMudar = useCallback(
    (r: Partial<MeuRestaurante>) => setRestaurante((atual) => (atual ? { ...atual, ...r } : atual)),
    [],
  );
  return { token, restaurante, aoMudar, erro };
}
