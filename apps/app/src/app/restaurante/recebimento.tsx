import { PagamentosDaLoja } from '@/components/pagamentos-da-loja';
import { Tela } from '@/components/ui';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Atalho do painel para a parte Pagamentos de Minha loja. É também para onde o dono volta depois de conectar a conta. */
export default function RecebimentoTela() {
  useExigirLogin();
  return (
    <Tela>
      <PagamentosDaLoja />
    </Tela>
  );
}
