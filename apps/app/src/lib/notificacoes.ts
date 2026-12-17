import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { api } from './api';

// Com o app aberto, a notificação também aparece no topo da tela.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let tokenDoCelular: string | null = null;

/** O celular recebe push: a notificação já avisa, então a tela não precisa avisar de novo. */
export function pushAtivo(): boolean {
  return tokenDoCelular !== null;
}

/**
 * Pede permissão, pega o token de push do Expo e registra o celular na API.
 * Só funciona no app instalado (não no simulador nem na web) e com o projeto ligado ao EAS.
 */
export async function registrarCelular(tokenSessao: string) {
  if (!Device.isDevice) return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('Notificações: projeto ainda não ligado ao EAS (rode "eas init").');
    return;
  }
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('pedidos', {
      name: 'Pedidos e entregas',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
      sound: 'default',
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;

  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  tokenDoCelular = data;
  await api('/dispositivos', { metodo: 'POST', token: tokenSessao, corpo: { token: data, plataforma: Platform.OS } });
}

/** Ao sair da conta, o celular para de receber os avisos dela. */
export async function esquecerCelular(tokenSessao: string) {
  if (!tokenDoCelular) return;
  await api(`/dispositivos/${encodeURIComponent(tokenDoCelular)}`, { metodo: 'DELETE', token: tokenSessao }).catch(
    () => {},
  );
  tokenDoCelular = null;
}

function abrir(dados: Record<string, unknown> | undefined) {
  const pedidoId = typeof dados?.pedidoId === 'string' ? dados.pedidoId : undefined;
  switch (dados?.tela) {
    case 'entregador':
      router.push('/entregador');
      break;
    case 'restaurante/pedidos':
      router.push('/restaurante/pedidos');
      break;
    case 'restaurante/mesas':
      // Pedido novo na mesa do garçom: abre a tela Mesas já com essa mesa em destaque.
      if (typeof dados?.mesaId === 'string')
        router.push({ pathname: '/restaurante/mesas', params: { mesa: dados.mesaId } });
      else router.push('/restaurante/mesas');
      break;
    case 'restaurante/caixa':
      router.push('/restaurante/caixa');
      break;
    case 'pedido':
      if (pedidoId) router.push({ pathname: '/pedido/[id]', params: { id: pedidoId } });
      break;
  }
}

/** Tocar na notificação abre a tela certa: a entrega, o painel de pedidos ou o pedido do cliente. */
export function useAbrirAoTocar() {
  const ultima = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (ultima?.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      abrir(ultima.notification.request.content.data);
      Notifications.clearLastNotificationResponse();
    }
  }, [ultima]);
}
