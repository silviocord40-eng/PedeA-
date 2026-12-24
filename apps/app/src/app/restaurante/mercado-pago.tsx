import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Erro, Tela } from '@/components/ui';
import { api, ErroApi } from '@/lib/api';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Volta do Mercado Pago, depois que o dono autoriza a conta da loja. */
export default function MercadoPagoTela() {
  const { token } = useExigirLogin();
  const { code, state } = useLocalSearchParams<{ code?: string; state?: string }>();
  const [erro, setErro] = useState<string | null>(null);
  const comecou = useRef(false);

  useEffect(() => {
    // O código só vale uma vez.
    if (!token || !code || !state || comecou.current) return;
    comecou.current = true;
    api('/restaurantes/meu/recebimento/concluir', { metodo: 'POST', token, corpo: { codigo: code, state } })
      .then(() => router.replace({ pathname: '/restaurante/recebimento', params: { guia: 'inicio' } }))
      .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
  }, [token, code, state]);

  const problema = erro ?? (!code || !state ? 'A conta não foi autorizada no Mercado Pago.' : null);
  return (
    <Tela>
      {problema ? (
        <>
          <Erro mensagem={problema} />
          <Botao titulo="Voltar para Pagamentos" onPress={() => router.replace('/restaurante/recebimento')} />
        </>
      ) : (
        <>
          <ThemedText>Conectando o Mercado Pago...</ThemedText>
          <ActivityIndicator />
        </>
      )}
    </Tela>
  );
}
