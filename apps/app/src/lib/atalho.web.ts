import { useEffect, useState } from 'react';

import { API_URL } from '@/lib/api';

/** Como o cliente salva o atalho neste celular. */
export type ModoAtalho = 'instalar' | 'iphone' | 'abrir-no-navegador' | 'menu';

interface PedidoDeInstalacao extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// O Chrome avisa uma vez que o atalho pode ser criado; guardamos o aviso para o botão usar depois.
let pedido: PedidoDeInstalacao | null = null;
let instalado = false;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pedido = e as PedidoDeInstalacao;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    instalado = true;
    pedido = null;
    avisar();
  });
}

function abertoComoAtalho() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function modoAtual(): ModoAtalho | null {
  if (typeof window === 'undefined' || instalado || abertoComoAtalho()) return null;
  if (pedido) return 'instalar';
  const ua = navigator.userAgent;
  // Navegador de dentro do Instagram/Facebook não cria atalho: precisa abrir no navegador do celular.
  if (/Instagram|FBAN|FBAV|Line\//i.test(ua)) return 'abrir-no-navegador';
  const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iphone) return 'iphone';
  return 'menu';
}

/** Coloca no <head> o manifesto e o ícone do restaurante, se a página ainda não tiver. */
function prepararCabecalho(slug: string, nome: string) {
  const base = `${API_URL}/lojas/link/${slug}`;
  const garantir = (seletor: string, criar: () => HTMLElement) => {
    if (!document.head.querySelector(seletor)) document.head.appendChild(criar());
  };
  const link = (rel: string, href: string) => () => Object.assign(document.createElement('link'), { rel, href });
  const meta = (name: string, content: string) => () =>
    Object.assign(document.createElement('meta'), { name, content });
  garantir('link[rel="manifest"]', link('manifest', `${base}/manifest.webmanifest`));
  garantir('link[rel="apple-touch-icon"]', link('apple-touch-icon', `${base}/icone-192.png`));
  garantir('meta[name="apple-mobile-web-app-capable"]', meta('apple-mobile-web-app-capable', 'yes'));
  garantir('meta[name="mobile-web-app-capable"]', meta('mobile-web-app-capable', 'yes'));
  const titulo = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (titulo) titulo.content = nome;
  else document.head.appendChild(meta('apple-mobile-web-app-title', nome)());
}

/** Atalho do link de pedidos na tela inicial do celular. */
export function useAtalho(slug: string | null, nome: string | null) {
  const [modo, setModo] = useState<ModoAtalho | null>(modoAtual);

  useEffect(() => {
    const atualizar = () => setModo(modoAtual());
    ouvintes.add(atualizar);
    atualizar();
    return () => {
      ouvintes.delete(atualizar);
    };
  }, []);

  useEffect(() => {
    if (slug && nome) prepararCabecalho(slug, nome);
  }, [slug, nome]);

  async function instalar() {
    if (!pedido) return false;
    const atual = pedido;
    await atual.prompt();
    const { outcome } = await atual.userChoice;
    pedido = null; // O Chrome só deixa usar o aviso uma vez.
    if (outcome === 'accepted') instalado = true;
    avisar();
    return outcome === 'accepted';
  }

  return { modo, instalar };
}
