import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, ErroApi, type Usuario } from './api';
import { armazenamento } from './armazenamento';
import { esquecerCelular, registrarCelular, useAbrirAoTocar } from './notificacoes';

const CHAVE_TOKEN = 'pedeai.token';

interface Sessao {
  carregando: boolean;
  token: string | null;
  usuario: Usuario | null;
  iniciar: (token: string, usuario: Usuario) => Promise<void>;
  atualizarUsuario: () => Promise<void>;
  sair: () => Promise<void>;
}

const SessaoContext = createContext<Sessao | null>(null);

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [usuario, setUsuario] = useState<Usuario | null>(null);

  const sair = useCallback(async () => {
    if (token) await esquecerCelular(token);
    await armazenamento.apagar(CHAVE_TOKEN);
    setToken(null);
    setUsuario(null);
  }, [token]);

  // Com a sessão aberta, registra o celular para receber notificações.
  useEffect(() => {
    if (token) registrarCelular(token).catch((e) => console.warn('Notificações:', e));
  }, [token]);
  useAbrirAoTocar();

  // Ao abrir o app, recupera a sessão salva e confere se o token ainda vale.
  useEffect(() => {
    (async () => {
      const salvo = await armazenamento.ler(CHAVE_TOKEN);
      if (salvo) {
        try {
          setUsuario(await api<Usuario>('/auth/eu', { token: salvo }));
          setToken(salvo);
        } catch (erro) {
          if (erro instanceof ErroApi && erro.status === 401) await armazenamento.apagar(CHAVE_TOKEN);
        }
      }
      setCarregando(false);
    })();
  }, []);

  const iniciar = useCallback(async (novoToken: string, novoUsuario: Usuario) => {
    await armazenamento.gravar(CHAVE_TOKEN, novoToken);
    setToken(novoToken);
    setUsuario(novoUsuario);
  }, []);

  const atualizarUsuario = useCallback(async () => {
    if (token) setUsuario(await api<Usuario>('/auth/eu', { token }));
  }, [token]);

  const valor = useMemo(
    () => ({ carregando, token, usuario, iniciar, atualizarUsuario, sair }),
    [carregando, token, usuario, iniciar, atualizarUsuario, sair],
  );
  return <SessaoContext.Provider value={valor}>{children}</SessaoContext.Provider>;
}

export function useSessao(): Sessao {
  const sessao = useContext(SessaoContext);
  if (!sessao) throw new Error('useSessao precisa estar dentro de SessaoProvider');
  return sessao;
}
