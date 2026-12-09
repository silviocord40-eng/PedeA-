import { Platform, Vibration } from 'react-native';

/**
 * Aviso de entrega nova enquanto o app está aberto.
 * No navegador usa a notificação do sistema, se a pessoa permitir; no celular, vibra.
 * A notificação com o app fechado (push) vem com a versão instalável do app.
 */
export function avisar(titulo: string, corpo: string) {
  if (Platform.OS === 'web') {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(titulo, { body: corpo });
    }
    return;
  }
  Vibration.vibrate([0, 400, 200, 400]);
}

export function podePedirPermissao(): boolean {
  return Platform.OS === 'web' && typeof Notification !== 'undefined' && Notification.permission === 'default';
}

export async function pedirPermissao() {
  if (typeof Notification !== 'undefined') await Notification.requestPermission();
}
