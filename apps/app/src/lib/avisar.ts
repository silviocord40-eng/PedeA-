import { Platform, Vibration } from 'react-native';

/**
 * Aviso enquanto o app está aberto: pedido novo para o restaurante, mudança no pedido para o cliente.
 * No navegador usa a notificação do sistema, se a pessoa permitir, e toca um som; no celular, vibra.
 * Com o app instalado e o push ligado, quem avisa é a notificação push (veja lib/notificacoes.ts).
 */
export function avisar(titulo: string, corpo: string, opcoes: { som?: boolean } = {}) {
  if (Platform.OS === 'web') {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(titulo, { body: corpo, tag: `${titulo}|${corpo}` });
      } catch {
        // Alguns navegadores de celular só mostram notificação pelo service worker: o som e o banner bastam.
      }
    }
    if (opcoes.som) tocarSom();
    return;
  }
  Vibration.vibrate([0, 400, 200, 400]);
}

export function podePedirPermissao(): boolean {
  return Platform.OS === 'web' && typeof Notification !== 'undefined' && Notification.permission === 'default';
}

export async function pedirPermissao() {
  prepararSom();
  if (typeof Notification !== 'undefined') await Notification.requestPermission();
}

// ---------- Som (só na web) ----------

let audio: AudioContext | null = null;

/** O navegador só deixa tocar som depois que a pessoa toca na página: liga o áudio no primeiro toque. */
function prepararSom() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const Contexto = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Contexto) return;
  audio ??= new Contexto();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
}

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('pointerdown', prepararSom, { passive: true });
  window.addEventListener('keydown', prepararSom);
}

/** "Plim-plim" curto, tocado três vezes, para chamar a atenção de quem está no balcão. */
export function tocarSom() {
  if (!audio || audio.state !== 'running') return;
  const inicio = audio.currentTime;
  for (let vez = 0; vez < 3; vez++) {
    for (const [i, freq] of [880, 1320].entries()) {
      const t = inicio + vez * 0.7 + i * 0.18;
      const osc = audio.createOscillator();
      const volume = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      volume.gain.setValueAtTime(0.0001, t);
      volume.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(volume).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    }
  }
}
