import { Inject, Injectable, Logger } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { ContasMercadoPago } from './contas-mercado-pago.js';
import { type CobrancaCriada, ErroGateway, type Estorno, GatewayPagamento, type NovaCobranca } from './gateway.js';
import { ErroMercadoPago, MercadoPago } from './mercado-pago.js';

const MINUTO = 60_000;
/** Quanto tempo o cliente tem para abrir a página de pagamento. */
const PAGINA_VALE_MS = 60 * MINUTO;
/** O Pix gerado no último minuto da página ainda vale 30 (o mínimo do Mercado Pago). */
const PAGAMENTO_VALE_MS = 95 * MINUTO;
/** Depois disto, nenhum pagamento novo chega: o pedido não pago é cancelado. */
export const COBRANCA_ENCERRA_MS = 100 * MINUTO;

/** Cobra na conta do Mercado Pago da própria loja, conectada pelo dono em Minha loja > Pagamentos. */
@Injectable()
export class GatewayMercadoPago extends GatewayPagamento {
  readonly nome = 'mercado_pago';
  readonly exigeContaRecebedor = true;
  readonly formaNaPagina = true;
  private readonly logger = new Logger('MercadoPago');

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly mp: MercadoPago,
    private readonly contas: ContasMercadoPago,
  ) {
    super();
  }

  async criarCobranca(c: NovaCobranca): Promise<CobrancaCriada> {
    try {
      const pagina = await this.contas.usar(c.restaurante.id, (token) =>
        this.mp.criarPagina(token, {
          referencia: c.pedidoId,
          titulo: `Pedido em ${c.restaurante.nome}`,
          valorCentavos: c.valorCentavos,
          pagador: c.nomePagador,
          loja: c.restaurante.nome,
          retorno: `${this.config.appUrl}/pedido/${c.pedidoId}`,
          paginaExpira: new Date(Date.now() + PAGINA_VALE_MS),
          pagamentoExpira: new Date(Date.now() + PAGAMENTO_VALE_MS),
        }),
      );
      return { gatewayId: pagina.id, urlPagamento: pagina.init_point };
    } catch (e) {
      if (e instanceof ErroGateway) throw e;
      this.logger.error(`Página de pagamento não criada: ${(e as Error).message}`);
      throw new ErroGateway('O pagamento está fora do ar agora. Tente de novo em instantes ou pague na entrega.');
    }
  }

  async estornar(e: Estorno): Promise<void> {
    const pagamentoId = e.gatewayPagamentoId;
    if (!pagamentoId) throw new ErroGateway('Pagamento não encontrado no Mercado Pago.');
    try {
      const situacao = await this.contas.usar(e.restauranteId, async (token) => {
        // Uma tentativa anterior pode ter dado certo sem a resposta chegar, ou a loja devolveu direto no Mercado Pago.
        const p = await this.mp.pagamento(token, pagamentoId);
        if (foiDevolvido(p)) return 'approved';
        // Mesma chave até haver uma recusa: repetir não devolve em dobro.
        return (await this.mp.devolver(token, pagamentoId, `estorno-${e.id}-${pagamentoId}-${e.tentativas}`)).status;
      });
      if (situacao === 'rejected' || situacao === 'cancelled')
        throw new ErroGateway('O Mercado Pago recusou a devolução.', true);
      if (situacao !== 'approved') throw new ErroGateway('O Mercado Pago está analisando a devolução.');
    } catch (erro) {
      if (erro instanceof ErroGateway) throw erro;
      this.logger.error(`Estorno do pagamento ${pagamentoId}: ${(erro as Error).message}`);
      throw new ErroGateway(motivoDaRecusa(erro), erro instanceof ErroMercadoPago && erro.status < 500);
    }
  }
}

function motivoDaRecusa(erro: unknown): string {
  if (!(erro instanceof ErroMercadoPago) || erro.status >= 500) return 'O Mercado Pago não respondeu.';
  if (/insufficient|balance|saldo|not enough|amount_not/i.test(erro.corpo))
    return 'Saldo insuficiente na conta do Mercado Pago.';
  if (/\b(2024|15016)\b|too old/i.test(erro.corpo))
    return 'O prazo de 180 dias do Mercado Pago para devolver já passou.';
  return `O Mercado Pago recusou a devolução (erro ${erro.status}).`;
}

/** O valor inteiro já voltou para quem pagou (devolução ou contestação do cartão). */
export const foiDevolvido = (p: { status: string; transaction_amount: number; transaction_amount_refunded?: number }) =>
  p.status === 'refunded' ||
  p.status === 'charged_back' ||
  (p.transaction_amount_refunded ?? 0) >= p.transaction_amount;
