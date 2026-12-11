import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

/**
 * WhatsApp da equipe do PedeAí, com DDD (ex.: 27999999999). Vem de EXPO_PUBLIC_WHATSAPP_PEDEAI;
 * sem ele, o botão fixo só aparece nas páginas de loja que cadastraram o WhatsApp.
 */
const NUMERO_PEDEAI = process.env.EXPO_PUBLIC_WHATSAPP_PEDEAI ?? '';

/** Link do wa.me para o número (com ou sem +55), ou null se o número não serve. */
export function linkWhatsApp(numero: string, mensagem: string): string | null {
  const digitos = numero.replace(/\D/g, '');
  if (digitos.length < 10) return null;
  const internacional = digitos.startsWith('55') && digitos.length > 11 ? digitos : `55${digitos}`;
  return `https://wa.me/${internacional}?text=${encodeURIComponent(mensagem)}`;
}

/** Com quem o botão fixo fala: a loja aberta na tela, se ela cadastrou o WhatsApp, ou a equipe do PedeAí. */
interface Destino {
  link: string | null;
  rotulo: string;
  /** Logo da loja, quando o botão fala com ela: aparece no lugar do ícone do WhatsApp. */
  logoUrl?: string | null;
}

interface LojaDoBotao {
  nome: string;
  whatsapp: string;
  logoUrl?: string | null;
}

const LojaContext = createContext<{ definir: (loja: LojaDoBotao | null) => void } | null>(null);
const DestinoContext = createContext<Destino>({ link: null, rotulo: '' });

export function WhatsAppProvider({ children }: { children: ReactNode }) {
  const [loja, setLoja] = useState<LojaDoBotao | null>(null);
  const destino = useMemo<Destino>(() => {
    const daLoja = loja ? linkWhatsApp(loja.whatsapp, `Olá, ${loja.nome}! Vim pelo cardápio do PedeAí.`) : null;
    if (daLoja) return { link: daLoja, rotulo: `Falar com ${loja!.nome} pelo WhatsApp`, logoUrl: loja!.logoUrl };
    return {
      link: linkWhatsApp(NUMERO_PEDEAI, 'Olá, equipe PedeAí! Preciso de ajuda.'),
      rotulo: 'Falar com a equipe do PedeAí pelo WhatsApp',
    };
  }, [loja]);
  const controle = useMemo(() => ({ definir: setLoja }), []);
  return (
    <LojaContext.Provider value={controle}>
      <DestinoContext.Provider value={destino}>{children}</DestinoContext.Provider>
    </LojaContext.Provider>
  );
}

export function useDestinoWhatsApp(): Destino {
  return useContext(DestinoContext);
}

/** Na página de uma loja, o botão fixo de WhatsApp fala com a loja (enquanto a página estiver aberta). */
export function useWhatsAppDaLoja(
  loja: { nome: string; whatsapp?: string | null; logoUrl?: string | null } | null | undefined,
) {
  const controle = useContext(LojaContext);
  const nome = loja?.nome;
  const whatsapp = loja?.whatsapp;
  const logoUrl = loja?.logoUrl;
  useEffect(() => {
    if (!controle || !nome || !whatsapp) return;
    controle.definir({ nome, whatsapp, logoUrl });
    return () => controle.definir(null);
  }, [controle, nome, whatsapp, logoUrl]);
}
