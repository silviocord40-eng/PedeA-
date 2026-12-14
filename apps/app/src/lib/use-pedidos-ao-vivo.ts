import { fetch } from 'expo/fetch';
import { useEffect, useRef, useState } from 'react';

import { API_URL } from '@/lib/api';

/**
 * Painel de pedidos em tempo real: mantém aberta a conexão /restaurantes/meu/pedidos/ao-vivo
 * (Server-Sent Events) e chama `aoMudar` assim que chega um pedido novo ou muda um status.
 * Se a conexão cair, tenta de novo sozinho. Devolve se está conectado agora.
 */
export function usePedidosAoVivo(token: string | null | undefined, aoMudar: () => void): boolean {
  return useAoVivo('/restaurantes/meu/pedidos/ao-vivo', token, aoMudar);
}

/**
 * Telas do cliente em tempo real (acompanhar o pedido, fidelidade): conexão /pedidos/ao-vivo, que avisa
 * a cada pedido novo ou mudança de status dos pedidos do cliente logado.
 */
export function useMeusPedidosAoVivo(token: string | null | undefined, aoMudar: () => void): boolean {
  return useAoVivo('/pedidos/ao-vivo', token, aoMudar);
}

function useAoVivo(caminho: string, token: string | null | undefined, aoMudar: () => void): boolean {
  const ref = useRef(aoMudar);
  ref.current = aoMudar;
  const [conectado, setConectado] = useState(false);

  useEffect(() => {
    if (!token) return;
    let parado = false;
    let controle: AbortController | null = null;
    let espera: ReturnType<typeof setTimeout> | null = null;
    let agrupar: ReturnType<typeof setTimeout> | null = null;

    // Vários avisos juntos (ex.: dois pedidos no mesmo segundo) viram uma recarga só.
    const avisar = () => {
      if (agrupar) return;
      agrupar = setTimeout(() => {
        agrupar = null;
        ref.current();
      }, 300);
    };

    async function conectar(tentativa: number) {
      if (parado) return;
      controle = new AbortController();
      let recebeuAlgo = false;
      try {
        const resposta = await fetch(`${API_URL}${caminho}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          signal: controle.signal,
        });
        if (!resposta.ok || !resposta.body) throw new Error(`HTTP ${resposta.status}`);
        setConectado(true);
        // Ao (re)conectar, recarrega: algo pode ter mudado enquanto estava sem conexão.
        if (tentativa > 0) avisar();
        const leitor = resposta.body.getReader();
        const decodificador = new TextDecoder();
        let texto = '';
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          recebeuAlgo = true;
          texto += decodificador.decode(value, { stream: true });
          let fim: number;
          while ((fim = texto.indexOf('\n\n')) >= 0) {
            const bloco = texto.slice(0, fim);
            texto = texto.slice(fim + 2);
            if (/^event: pedido$/m.test(bloco)) avisar();
          }
        }
      } catch {
        // Caiu, ou a tela fechou: tenta de novo abaixo.
      }
      if (parado) return;
      setConectado(false);
      const proxima = recebeuAlgo ? 1 : tentativa + 1;
      espera = setTimeout(() => conectar(proxima), Math.min(1000 * 2 ** (proxima - 1), 15000));
    }

    conectar(0);
    return () => {
      parado = true;
      controle?.abort();
      if (espera) clearTimeout(espera);
      if (agrupar) clearTimeout(agrupar);
      setConectado(false);
    };
  }, [caminho, token]);

  return conectado;
}
