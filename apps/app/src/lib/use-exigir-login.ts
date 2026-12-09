import { router } from 'expo-router';
import { useEffect } from 'react';

import { useSessao } from './sessao';

/** Manda para a tela de entrar quem abrir uma tela que exige login. */
export function useExigirLogin() {
  const sessao = useSessao();
  useEffect(() => {
    if (!sessao.carregando && !sessao.token) router.replace('/entrar');
  }, [sessao.carregando, sessao.token]);
  return sessao;
}
