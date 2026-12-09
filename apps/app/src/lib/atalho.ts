/** No app instalado (Android/iOS) não há atalho a salvar: só na versão web. */
export type ModoAtalho = 'instalar' | 'iphone' | 'abrir-no-navegador' | 'menu';

export function useAtalho(_slug: string | null, _nome: string | null) {
  return { modo: null as ModoAtalho | null, instalar: async () => false };
}
