import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';

import { api } from './api';

export type EstadoLocalizacao = 'desligado' | 'pedindo' | 'enviando' | 'negado' | 'erro';

/**
 * Enquanto `ativo` (o entregador tem entrega em rota), acompanha o GPS do celular
 * e manda a posição para a API no máximo a cada 15 segundos.
 * Funciona com o app aberto; com o app em segundo plano fica para a versão seguinte.
 */
export function useEnviarLocalizacao(ativo: boolean, token: string | null): EstadoLocalizacao {
  const [estado, setEstado] = useState<EstadoLocalizacao>('desligado');
  const ultimoEnvio = useRef(0);

  useEffect(() => {
    if (!ativo || !token) {
      setEstado('desligado');
      return;
    }
    let assinatura: Location.LocationSubscription | null = null;
    let cancelado = false;

    async function enviar(p: Location.LocationObject) {
      const agora = Date.now();
      if (agora - ultimoEnvio.current < 15000) return;
      ultimoEnvio.current = agora;
      try {
        await api('/entregador/localizacao', {
          metodo: 'POST',
          token,
          corpo: { latitude: p.coords.latitude, longitude: p.coords.longitude },
        });
        setEstado('enviando');
      } catch {
        setEstado('erro');
      }
    }

    (async () => {
      setEstado('pedindo');
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (cancelado) return;
      if (status !== 'granted') {
        setEstado('negado');
        return;
      }
      ultimoEnvio.current = 0;
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 15000, distanceInterval: 25 },
        enviar,
      );
      if (cancelado) sub.remove();
      else assinatura = sub;
    })().catch(() => setEstado('erro'));

    return () => {
      cancelado = true;
      assinatura?.remove();
    };
  }, [ativo, token]);

  return estado;
}
