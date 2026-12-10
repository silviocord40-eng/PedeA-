import { Logger } from '@nestjs/common';
import {
  type CobrancaCriada,
  type ContaRecebedorCriada,
  type DadosRecebedor,
  ErroGateway,
  GatewayPagamento,
  type NovaCobranca,
} from './gateway.js';

export interface ConfigAsaas {
  apiKey: string;
  ambiente: 'sandbox' | 'producao';
  /** Token que o Asaas manda no cabeçalho "asaas-access-token" de cada webhook. */
  webhookToken: string;
}

type Fetch = typeof fetch;

/**
 * Asaas (https://docs.asaas.com). Cada restaurante tem uma subconta, criada pelo PedeAí; a cobrança é feita
 * na conta do PedeAí com split de 100% do valor líquido para a carteira (walletId) do restaurante.
 * O restaurante ativa a subconta pelo e-mail que o Asaas manda, cadastra a conta bancária dele lá e saca
 * (ou deixa a transferência automática ligada). Estornos desfazem o split sozinhos.
 */
export class GatewayAsaas extends GatewayPagamento {
  readonly nome = 'asaas';
  readonly exigeCpf = true;
  readonly exigeContaRecebedor = true;
  private readonly logger = new Logger('Asaas');
  private readonly base: string;

  constructor(
    private readonly config: ConfigAsaas,
    private readonly http: Fetch = fetch,
  ) {
    super();
    this.base = config.ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
  }

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    if (!c.contaRecebedorId) throw new ErroGateway('Este restaurante ainda não recebe pagamento pelo app.');
    if (!c.pagador.cpf) throw new ErroGateway('Informe seu CPF para pagar pelo app.');

    const gatewayClienteId = c.pagador.gatewayClienteId ?? (await this.criarCliente(c));
    const pagamento = await this.chamar<{ id: string; invoiceUrl?: string }>('POST', '/payments', {
      customer: gatewayClienteId,
      billingType: c.forma === 'pix' ? 'PIX' : 'CREDIT_CARD',
      value: c.valorCentavos / 100,
      dueDate: hojeEmBrasilia(),
      description: c.descricao,
      externalReference: c.pedidoId,
      // Todo o valor líquido (depois da tarifa do Asaas) vai para o restaurante.
      split: [{ walletId: c.contaRecebedorId, percentualValue: 100 }],
    });

    let pixCopiaECola: string | undefined;
    if (c.forma === 'pix') {
      const qr = await this.chamar<{ payload: string }>('GET', `/payments/${pagamento.id}/pixQrCode`);
      pixCopiaECola = qr.payload;
    }
    return { gatewayId: pagamento.id, pixCopiaECola, urlPagamento: pagamento.invoiceUrl, gatewayClienteId };
  }

  async estornar(gatewayId: string, valorCentavos: number): Promise<void> {
    await this.chamar('POST', `/payments/${gatewayId}/refund`, {
      value: valorCentavos / 100,
      description: 'Pedido cancelado no PedeAí',
    });
  }

  async criarContaRecebedor(d: DadosRecebedor): Promise<ContaRecebedorCriada> {
    const conta = await this.chamar<{ walletId: string }>('POST', '/accounts', {
      name: d.nome,
      email: d.email,
      cpfCnpj: d.cpfCnpj,
      mobilePhone: d.celular.replace(/^\+55/, ''),
      incomeValue: d.faturamentoMensalCentavos / 100,
      address: d.endereco,
      addressNumber: d.numero,
      complement: d.complemento ?? undefined,
      province: d.bairro,
      postalCode: d.cep,
      ...(d.nascimento ? { birthDate: d.nascimento } : {}),
      ...(d.tipoEmpresa ? { companyType: d.tipoEmpresa } : {}),
    });
    return { contaId: conta.walletId };
  }

  private async criarCliente(c: NovaCobranca): Promise<string> {
    const cliente = await this.chamar<{ id: string }>('POST', '/customers', {
      name: c.pagador.nome,
      cpfCnpj: c.pagador.cpf,
      mobilePhone: c.pagador.telefone.replace(/^\+55/, ''),
      externalReference: c.pagador.usuarioId,
      // Quem avisa o cliente é o app; o Asaas não manda e-mail nem SMS de cobrança.
      notificationDisabled: true,
    });
    return cliente.id;
  }

  private async chamar<T>(metodo: 'GET' | 'POST', caminho: string, corpo?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await this.http(`${this.base}${caminho}`, {
        method: metodo,
        headers: {
          access_token: this.config.apiKey,
          'Content-Type': 'application/json',
          'User-Agent': 'PedeAi',
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      this.logger.error(`${metodo} ${caminho} falhou: ${(e as Error).message}`);
      throw new ErroGateway('O pagamento está fora do ar agora. Tente de novo em instantes.');
    }
    const dados = (await res.json().catch(() => ({}))) as { errors?: { description?: string }[] };
    if (!res.ok) {
      const motivo = dados.errors?.map((e) => e.description).filter(Boolean).join(' ') || `HTTP ${res.status}`;
      this.logger.error(`${metodo} ${caminho}: ${motivo}`);
      throw new ErroGateway(res.status >= 500 ? 'O pagamento está fora do ar agora. Tente de novo em instantes.' : motivo);
    }
    return dados as T;
  }
}

/** Data de hoje (AAAA-MM-DD) no horário de Brasília: o vencimento da cobrança. */
export function hojeEmBrasilia(agora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
}
