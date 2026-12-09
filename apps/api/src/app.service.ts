import { Injectable } from '@nestjs/common';
import { formatarPreco, PRECO_PLANO_CENTAVOS } from '@pedeai/shared';

export interface StatusApi {
  nome: string;
  status: 'ok';
  plano: string;
}

@Injectable()
export class AppService {
  status(): StatusApi {
    return { nome: 'API PedeAí', status: 'ok', plano: `${formatarPreco(PRECO_PLANO_CENTAVOS)} por mês` };
  }
}
