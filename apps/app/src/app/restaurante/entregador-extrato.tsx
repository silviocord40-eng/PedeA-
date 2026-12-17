import { useLocalSearchParams } from 'expo-router';

import { ExtratoEntregas } from '@/components/extrato-entregas';
import { Tela } from '@/components/ui';
import { useExigirLogin } from '@/lib/use-exigir-login';

/**
 * Quanto o entregador tem a receber: o valor de cada entrega concluída (a taxa de entrega) e o total, no período
 * escolhido. O dono abre daqui pelo painel de Entregas ou pelo cadastro em Profissionais.
 */
export default function ExtratoEntregadorTela() {
  const { token } = useExigirLogin();
  const { id, nome } = useLocalSearchParams<{ id: string; nome?: string }>();
  return (
    <Tela>
      <ExtratoEntregas
        token={token}
        caminho={id ? `/restaurantes/meu/entregadores/${id}/extrato` : null}
        titulo={(dados) => dados?.entregador?.nome ?? nome ?? 'Entregador'}
        descricao={(n) =>
          `Valor de cada entrega concluída (a taxa de entrega) e o total que ${n.split(' ')[0]} tem a receber no período.`
        }
      />
    </Tela>
  );
}
