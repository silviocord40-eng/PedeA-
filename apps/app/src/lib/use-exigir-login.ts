import { router } from 'expo-router';
import { useEffect } from 'react';

import { useSessao } from './sessao';

export type PerfilLogin = 'cliente' | 'restaurante' | 'admin' | 'entregador';

/** Manda para a tela de entrar (no perfil certo) quem abrir uma tela que exige login. */
export function useExigirLogin(perfil: PerfilLogin = 'restaurante') {
  const sessao = useSessao();
  useEffect(() => {
    if (!sessao.carregando && !sessao.token) router.replace({ pathname: '/entrar', params: { perfil } });
  }, [sessao.carregando, sessao.token, perfil]);
  return sessao;
}
