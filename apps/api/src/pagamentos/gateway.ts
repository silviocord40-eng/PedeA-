import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';

import type { FormaPagamento as Forma } from '@pedeai/shared';

export type FormaPagamento = Forma;
/** Formas cobradas pelo gateway (pagas pelo app). */
export type FormaOnline = 'pix' | 'cartao';

/** Quem paga: o gateway real exige nome e CPF. */
export interface Pagador {
  usuarioId: string;
  nome: string;
  telefone: string;
  /** Só dígitos. */
  cpf: string | null;
  /** Cadastro já feito no gateway num pagamento anterior. */
  gatewayClienteId: string | null;
}

export interface NovaCobranca {
  pedidoId: string;
  valorCentavos: number;
  forma: FormaOnline;
  descricao: string;
  /** Conta do restaurante que recebe o valor do pedido (no Asaas, o walletId). */
  contaRecebedorId: string | null;
  pagador: Pagador;
}

export interface CobrancaCriada {
  gatewayId: string;
  /** Código Pix "copia e cola" (também vira o QR Code). */
  pixCopiaECola?: string;
  /** Página de pagamento hospedada pelo gateway (cartão; no Pix, mostra o QR Code). */
  urlPagamento?: string;
  /** Cadastro do pagador no gateway, para guardar e reaproveitar no próximo pedido. */
  gatewayClienteId?: string;
}

/** Dados para abrir a conta de recebimento do restaurante no gateway. */
export interface DadosRecebedor {
  nome: string;
  email: string;
  /** CPF ou CNPJ, só dígitos. */
  cpfCnpj: string;
  /** +55DDDNUMERO */
  celular: string;
  faturamentoMensalCentavos: number;
  cep: string;
  endereco: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  /** Só para CPF: AAAA-MM-DD. */
  nascimento: string | null;
  /** Só para CNPJ. */
  tipoEmpresa: TipoEmpresa | null;
}

export const TIPOS_EMPRESA = ['MEI', 'LIMITED', 'INDIVIDUAL', 'ASSOCIATION'] as const;
export type TipoEmpresa = (typeof TIPOS_EMPRESA)[number];

export interface ContaRecebedorCriada {
  /** Conta que recebe os pagamentos (no Asaas, o walletId). */
  contaId: string;
}

/** O gateway recusou ou não respondeu. A mensagem pode ser mostrada para quem está usando o app. */
export class ErroGateway extends Error {}

/**
 * Gateway de pagamento. O valor de cada pedido pago pelo app vai direto para a conta do restaurante
 * (split de pagamento); o PedeAí não fica com o dinheiro dos pedidos.
 */
export abstract class GatewayPagamento {
  abstract readonly nome: string;
  /** O gateway só cobra se o pagador informar o CPF. */
  abstract readonly exigeCpf: boolean;
  /** Só há pagamento pelo app para lojas com conta de recebimento. */
  abstract readonly exigeContaRecebedor: boolean;
  abstract criarCobranca(cobranca: NovaCobranca): Promise<CobrancaCriada>;
  abstract estornar(gatewayId: string, valorCentavos: number): Promise<void>;
  abstract criarContaRecebedor(dados: DadosRecebedor): Promise<ContaRecebedorCriada>;
}

/** Gateway de mentira para desenvolvimento: nada é cobrado de verdade. */
@Injectable()
export class GatewaySimulado extends GatewayPagamento {
  readonly nome = 'simulado';
  readonly exigeCpf = false;
  readonly exigeContaRecebedor = false;
  private readonly logger = new Logger('PagamentoSimulado');

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    const gatewayId = `sim_${randomUUID()}`;
    this.logger.log(
      `Cobrança ${c.forma} de ${c.valorCentavos} centavos criada para o pedido ${c.pedidoId}` +
        (c.contaRecebedorId ? `, repassada para a conta ${c.contaRecebedorId}.` : '.'),
    );
    return c.forma === 'pix'
      ? { gatewayId, pixCopiaECola: `PEDEAI-SIMULADO-PIX-${gatewayId}` }
      : { gatewayId, urlPagamento: `https://pagamento-simulado.pedeai.invalid/${gatewayId}` };
  }

  async estornar(gatewayId: string, valorCentavos: number): Promise<void> {
    this.logger.log(`Estorno de ${valorCentavos} centavos da cobrança ${gatewayId}.`);
  }

  async criarContaRecebedor(dados: DadosRecebedor): Promise<ContaRecebedorCriada> {
    const contaId = `sim_conta_${randomUUID()}`;
    this.logger.log(`Conta de recebimento ${contaId} criada para ${dados.nome}.`);
    return { contaId };
  }
}
