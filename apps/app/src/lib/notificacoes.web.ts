/** Na web não há push: os avisos aparecem com a página aberta (veja lib/avisar.ts). */
export async function registrarCelular(_tokenSessao: string) {}
export async function esquecerCelular(_tokenSessao: string) {}
export function useAbrirAoTocar() {}
export function pushAtivo(): boolean {
  return false;
}
