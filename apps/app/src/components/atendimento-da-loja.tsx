import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Pilulas } from '@/components/ui';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

type Atendimento = 'mesas' | 'delivery';

const OPCOES: { valor: Atendimento; rotulo: string }[] = [
  { valor: 'mesas', rotulo: 'Atendimento nas mesas' },
  { valor: 'delivery', rotulo: 'Somente delivery' },
];

/** Na tela Minha loja: o dono escolhe se atende nas mesas ou se trabalha somente com delivery. */
export function AtendimentoDaLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { atendeMesas, aceitaDelivery, aceitaRetirada, acesso } = restaurante;

  async function escolher(valor: Atendimento) {
    const mesas = valor === 'mesas';
    if (mesas === atendeMesas) return;
    setErro(null);
    setOcupado(true);
    try {
      // Somente delivery liga as entregas, se estavam desligadas.
      const corpo = mesas ? { atendeMesas: true } : { atendeMesas: false, aceitaDelivery: true };
      aoMudar(await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Como a loja atende</ThemedText>
      <Pilulas
        opcoes={OPCOES}
        valor={atendeMesas ? 'mesas' : 'delivery'}
        desativado={!acesso.dono || ocupado}
        aoEscolher={(v) => void escolher(v)}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {atendeMesas
          ? `O cliente é atendido nas mesas${aceitaDelivery ? ' e também pode pedir delivery pelo link' : ''}.`
          : `As mesas saem do painel e o QR Code delas não recebe pedidos. As mesas cadastradas ficam guardadas, caso você volte a atender nelas.${
              aceitaRetirada ? ' A retirada na loja continua ligada; para parar, use Entrega e retirada, logo abaixo.' : ''
            }`}
      </ThemedText>
      {!acesso.dono ? (
        <ThemedText type="small" themeColor="textSecondary">
          Só o dono do restaurante pode mudar esta opção.
        </ThemedText>
      ) : null}
      <Erro mensagem={erro} />
    </Cartao>
  );
}
