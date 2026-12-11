import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao } from '@/components/ui';
import { pedirPermissao, podePedirPermissao } from '@/lib/avisar';

/** No navegador, pede licença para mostrar notificações. Some depois que a pessoa responde. */
export function AtivarAvisos({ texto }: { texto: string }) {
  const [mostrar, setMostrar] = useState(podePedirPermissao());
  if (!mostrar) return null;
  return (
    <Cartao>
      <ThemedText type="small">{texto}</ThemedText>
      <Botao
        titulo="Ativar avisos"
        onPress={async () => {
          await pedirPermissao();
          setMostrar(false);
        }}
      />
    </Cartao>
  );
}
