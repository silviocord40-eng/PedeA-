import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Pilulas } from '@/components/ui';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

type Atendimento = 'mesas' | 'balcao' | 'delivery';

const OPCOES: { valor: Atendimento; rotulo: string }[] = [
  { valor: 'mesas', rotulo: 'Atendimento nas mesas e delivery' },
  { valor: 'balcao', rotulo: 'Balcão e delivery' },
  { valor: 'delivery', rotulo: 'Somente delivery' },
];

/** Na tela Minha loja: o dono escolhe se atende nas mesas e com delivery, no balcão e com delivery, ou somente com delivery. */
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
  const { atendeMesas, atendeBalcao, acesso } = restaurante;

  const atual: Atendimento = atendeMesas ? 'mesas' : atendeBalcao ? 'balcao' : 'delivery';

  async function escolher(valor: Atendimento) {
    if (valor === atual) return;
    setErro(null);
    setOcupado(true);
    try {
      // Todas as opções incluem delivery: escolher liga as entregas, se estavam desligadas. O balcão liga a retirada.
      const corpo = {
        atendeMesas: valor === 'mesas',
        atendeBalcao: valor === 'balcao',
        aceitaDelivery: true,
        ...(valor === 'balcao' ? { aceitaRetirada: true } : {}),
      };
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
        valor={atual}
        desativado={!acesso.dono || ocupado}
        aoEscolher={(v) => void escolher(v)}
      />
      <ThemedText type="small" themeColor="textSecondary">
        {explicar(restaurante)}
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

function explicar({ atendeMesas, atendeBalcao, aceitaDelivery, aceitaRetirada }: MeuRestaurante): string {
  const semEntregas = ' As entregas estão desligadas agora; para ligar, use Entrega e retirada, logo abaixo.';
  if (atendeMesas)
    return aceitaDelivery
      ? 'O cliente é atendido nas mesas e também pode pedir delivery pelo link.'
      : `O cliente é atendido nas mesas.${semEntregas}`;
  if (atendeBalcao)
    return `A equipe lança a venda de quem pede na loja em Venda no balcão, no painel, e o caixa recebe.${
      aceitaRetirada ? ' Pelo link, o cliente também pode pedir e retirar na loja.' : ''
    } As mesas saem do painel, mas o cadastro delas fica guardado.${aceitaDelivery ? '' : semEntregas}`;
  return `As mesas saem do painel e o QR Code delas não recebe pedidos. As mesas cadastradas ficam guardadas, caso você volte a atender nelas.${
    aceitaRetirada ? ' A retirada na loja continua ligada; para parar, use Entrega e retirada, logo abaixo.' : ''
  }${aceitaDelivery ? '' : semEntregas}`;
}
