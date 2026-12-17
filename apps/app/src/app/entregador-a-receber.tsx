import { ExtratoEntregas } from '@/components/extrato-entregas';
import { Tela } from '@/components/ui';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Tela do entregador: o valor de cada entrega que ele concluiu e o total a receber do restaurante, por período. */
export default function AReceberTela() {
  const { token } = useExigirLogin('entregador');
  return (
    <Tela>
      <ExtratoEntregas
        token={token}
        caminho="/entregador/extrato"
        titulo={() => 'A receber'}
        descricao={() =>
          'Taxa de entrega de cada pedido que você entregou e o total que o restaurante tem a pagar a você no período.'
        }
      />
    </Tela>
  );
}
