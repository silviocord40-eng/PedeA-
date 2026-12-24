import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';

export interface ConfigMercadoPago {
  clientId: string;
  clientSecret: string;
  /** Conecta contas de teste: nada é cobrado de verdade. */
  teste: boolean;
}

export class ErroMercadoPago extends Error {
  constructor(
    readonly status: number,
    readonly corpo: string,
  ) {
    super(`Mercado Pago respondeu ${status}: ${corpo.slice(0, 300)}`);
  }
}

export interface TokensMercadoPago {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id: number;
  live_mode?: boolean;
}

export interface PagamentoMercadoPago {
  id: number;
  status: string;
  external_reference: string | null;
  collector_id?: number;
  currency_id: string;
  transaction_amount: number;
  transaction_amount_refunded?: number;
  payment_type_id: string;
  date_approved?: string | null;
}

/** Nome da loja na fatura do cartão: até 13 caracteres, sem acentos nem símbolos e, quando dá, sem cortar palavra. */
export function nomeNaFatura(loja: string): string {
  const palavras = loja
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toUpperCase()
    .split(' ');
  let nome = palavras[0].slice(0, 13);
  for (const p of palavras.slice(1)) {
    if (`${nome} ${p}`.length > 13) break;
    nome = `${nome} ${p}`;
  }
  return nome;
}

/** Por onde saem as chamadas ao Mercado Pago (trocado nos testes automáticos). */
@Injectable()
export class HttpMercadoPago {
  enviar(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
  }
}

/**
 * API do Mercado Pago. Cada chamada usa o token da conta da loja (OAuth): o dinheiro entra e sai direto da conta
 * dela, e o PedeAí não passa pelo meio.
 */
@Injectable()
export class MercadoPago {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly http: HttpMercadoPago,
  ) {}

  /** O PedeAí já tem as chaves da aplicação dele no Mercado Pago. */
  get disponivel(): boolean {
    return !!this.config.mercadoPago;
  }

  get teste(): boolean {
    return !!this.config.mercadoPago?.teste;
  }

  urlAutorizacao(state: string, retorno: string): string {
    const url = new URL('https://auth.mercadopago.com/authorization');
    url.search = new URLSearchParams({
      client_id: this.config.mercadoPago?.clientId ?? '',
      response_type: 'code',
      platform_id: 'mp',
      state,
      redirect_uri: retorno,
    }).toString();
    return url.toString();
  }

  trocarCodigo(codigo: string, retorno: string) {
    return this.oauth({ grant_type: 'authorization_code', code: codigo, redirect_uri: retorno });
  }

  renovar(refreshToken: string) {
    return this.oauth({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  conta(token: string) {
    return this.chamar<{ nickname?: string; email?: string }>('/users/me', { token });
  }

  pagamento(token: string, id: string) {
    return this.chamar<PagamentoMercadoPago>(`/v1/payments/${encodeURIComponent(id)}`, { token });
  }

  /** Tentativas de pagamento de um pedido, da mais nova para a mais antiga. */
  async pagamentosDe(token: string, referencia: string) {
    const busca = new URLSearchParams({ external_reference: referencia, sort: 'date_created', criteria: 'desc' });
    return (await this.chamar<{ results: PagamentoMercadoPago[] }>(`/v1/payments/search?${busca}`, { token })).results;
  }

  /** Devolve o pagamento inteiro. */
  devolver(token: string, id: string, chaveUnica: string) {
    return this.chamar<{ id: number; status: string }>(`/v1/payments/${encodeURIComponent(id)}/refunds`, {
      token,
      corpo: {},
      chaveUnica,
    });
  }

  /** Página de pagamento (Checkout Pro) com Pix e cartão, sem boleto. */
  criarPagina(
    token: string,
    p: {
      referencia: string;
      titulo: string;
      valorCentavos: number;
      pagador: string;
      loja: string;
      retorno: string;
      /** Até quando dá para abrir a página, e até quando dá para pagar o Pix gerado nela. */
      paginaExpira: Date;
      pagamentoExpira: Date;
    },
  ) {
    return this.chamar<{ id: string; init_point: string }>('/checkout/preferences', {
      token,
      chaveUnica: p.referencia,
      corpo: {
        items: [
          { id: p.referencia, title: p.titulo, quantity: 1, currency_id: 'BRL', unit_price: p.valorCentavos / 100 },
        ],
        payer: { name: p.pagador },
        external_reference: p.referencia,
        // Vazio (nome só com símbolos): vale o nome da conta da loja.
        statement_descriptor: nomeNaFatura(p.loja) || undefined,
        back_urls: { success: p.retorno, pending: p.retorno, failure: p.retorno },
        // O Mercado Pago só volta sozinho para endereço https.
        ...(p.retorno.startsWith('https://') ? { auto_return: 'approved' } : {}),
        payment_methods: { excluded_payment_types: [{ id: 'ticket' }, { id: 'atm' }] },
        expires: true,
        expiration_date_to: p.paginaExpira.toISOString(),
        date_of_expiration: p.pagamentoExpira.toISOString(),
      },
    });
  }

  private oauth(dados: Record<string, string>) {
    const c = this.config.mercadoPago;
    return this.chamar<TokensMercadoPago>('/oauth/token', {
      corpo: {
        client_id: c?.clientId,
        client_secret: c?.clientSecret,
        ...(c?.teste ? { test_token: 'true' } : {}),
        ...dados,
      },
    });
  }

  /** Com corpo é POST; sem corpo, GET. */
  private async chamar<T>(caminho: string, o: { token?: string; corpo?: unknown; chaveUnica?: string }): Promise<T> {
    const res = await this.http.enviar(`https://api.mercadopago.com${caminho}`, {
      method: o.corpo === undefined ? 'GET' : 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}),
        ...(o.chaveUnica ? { 'X-Idempotency-Key': o.chaveUnica } : {}),
      },
      ...(o.corpo === undefined ? {} : { body: JSON.stringify(o.corpo) }),
    });
    if (!res.ok) throw new ErroMercadoPago(res.status, await res.text());
    return (await res.json()) as T;
  }
}
