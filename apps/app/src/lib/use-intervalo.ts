import { useEffect, useRef } from 'react';

/** Repete `acao` a cada `ms` enquanto a tela está aberta (até termos tempo real). */
export function useIntervalo(acao: () => void, ms: number, ativo = true) {
  const ref = useRef(acao);
  ref.current = acao;
  useEffect(() => {
    if (!ativo) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms, ativo]);
}
