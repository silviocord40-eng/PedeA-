import { Logger } from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import type { AmbienteFiscal } from './fiscal/focus-nfe.js';
import type { ConfigAsaas } from './pagamentos/gateway-asaas.js';
import type { ConfigMercadoPago } from './pagamentos/mercado-pago.js';

const logger = new Logger('Config');

export interface Config {
  /** postgres://... para PostgreSQL, ou pglite:<pasta> / pglite:memoria para o banco embutido. */
  databaseUrl: string;
  jwtSecret: string;
  /** Telefones (E.164) que entram como admin. */
  adminTelefones: string[];
  /** Endereço do app web, usado nos links dos QR Codes das mesas. */
  appUrl: string;
  /** Gateway de pagamento: "mercado_pago" cobra de verdade; "simulado" (padrão) não cobra nada. */
  gatewayPagamento: 'simulado' | 'mercado_pago';
  /** Aplicação do PedeAí no Mercado Pago, que conecta a conta de cada loja. */
  mercadoPago?: ConfigMercadoPago;
  /** Chaves do Asaas, o gateway antigo: só para terminar o que foi cobrado por ele. */
  asaas?: ConfigAsaas;
  /** Notas fiscais (Focus NFe): "homologacao" (padrão) só emite notas de teste, sem valor fiscal. */
  ambienteFiscal: AmbienteFiscal;
  /** "expo" envia notificações de verdade; "console" só mostra no terminal. */
  push: 'expo' | 'console';
  /** Demonstração: o código de login volta na resposta, sem SMS. Nunca ligue com clientes reais. */
  modoDemo: boolean;
  /** Token de acesso do Expo, se a conta exigir push com segurança extra. */
  expoAccessToken?: string;
  /** Chave do Google Maps (Places e Geocoding) para buscar endereços. Sem ela, o cliente digita o endereço. */
  googleMapsApiKey?: string;
}

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const producao = env.NODE_ENV === 'production';
  let jwtSecret = env.JWT_SECRET ?? '';
  if (!jwtSecret) {
    if (producao) throw new Error('JWT_SECRET é obrigatório em produção.');
    jwtSecret = 'segredo-de-desenvolvimento-nao-use-em-producao';
    logger.warn('JWT_SECRET não definido: usando um segredo de desenvolvimento.');
  }
  if (env.MODO_DEMO === 'sim') logger.warn('MODO_DEMO ligado: o código de login aparece na tela, sem SMS.');
  return {
    databaseUrl: env.DATABASE_URL ?? 'pglite:./.pglite',
    jwtSecret,
    // Aceita o celular em qualquer formato: +5527999999999, 27999999999, (27) 99999-9999...
    adminTelefones: (env.ADMIN_TELEFONES ?? '')
      .split(/[,;]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => {
        const n = normalizarTelefone(t);
        if (!n) logger.warn(`ADMIN_TELEFONES: "${t}" não é um celular válido e foi ignorado.`);
        return n;
      })
      .filter((t): t is string => !!t),
    appUrl: comEsquema(env.APP_URL ?? env.RENDER_EXTERNAL_URL ?? 'http://localhost:8081').replace(/\/$/, ''),
    ...lerGateway(env),
    ambienteFiscal: env.FOCUS_NFE_AMBIENTE === 'producao' ? 'producao' : 'homologacao',
    push: env.PUSH === 'expo' ? 'expo' : 'console',
    modoDemo: env.MODO_DEMO === 'sim',
    expoAccessToken: env.EXPO_ACCESS_TOKEN || undefined,
    googleMapsApiKey: env.GOOGLE_MAPS_API_KEY || undefined,
  };
}

/**
 * Com MERCADO_PAGO_CLIENT_ID e MERCADO_PAGO_CLIENT_SECRET, cobra de verdade pelo Mercado Pago. Sem eles, os pagamentos
 * são simulados. GATEWAY_PAGAMENTO é opcional: "simulado" força a simulação mesmo com as chaves.
 */
function lerGateway(env: NodeJS.ProcessEnv): Pick<Config, 'gatewayPagamento' | 'mercadoPago' | 'asaas'> {
  const gateway = (env.GATEWAY_PAGAMENTO ?? '').trim().toLowerCase();
  if (!['', 'simulado', 'mercado_pago', 'asaas'].includes(gateway))
    throw new Error(`GATEWAY_PAGAMENTO="${gateway}" não existe. Use "mercado_pago" ou "simulado".`);
  const asaas = lerAsaas(env);
  const clientId = env.MERCADO_PAGO_CLIENT_ID?.trim();
  const clientSecret = env.MERCADO_PAGO_CLIENT_SECRET?.trim();
  if (gateway !== 'simulado' && clientId && clientSecret) {
    const teste = env.MERCADO_PAGO_TEST_MODE === 'true';
    if (teste) logger.warn('Mercado Pago em modo de teste: nada é cobrado de verdade.');
    return { gatewayPagamento: 'mercado_pago', mercadoPago: { clientId, clientSecret, teste }, asaas };
  }
  if (gateway === 'mercado_pago')
    throw new Error('GATEWAY_PAGAMENTO=mercado_pago exige MERCADO_PAGO_CLIENT_ID e MERCADO_PAGO_CLIENT_SECRET.');
  if (gateway === 'asaas') {
    // Já cobrava de verdade: sem as chaves novas, o pagamento pelo app fica desligado, e não simulado.
    logger.warn('O Asaas foi trocado pelo Mercado Pago. Falta configurar as chaves: por enquanto só se paga na entrega.');
    return { gatewayPagamento: 'mercado_pago', asaas };
  }
  if (env.NODE_ENV === 'production') logger.warn('Pagamentos simulados: nenhum pedido pago pelo app é cobrado.');
  return { gatewayPagamento: 'simulado', asaas };
}

function lerAsaas(env: NodeJS.ProcessEnv): ConfigAsaas | undefined {
  const apiKey = env.ASAAS_API_KEY?.trim();
  const webhookToken = env.ASAAS_WEBHOOK_TOKEN?.trim();
  if (!apiKey || !webhookToken || webhookToken.length < 16) return undefined;
  return { apiKey, webhookToken, ambiente: env.ASAAS_AMBIENTE === 'producao' ? 'producao' : 'sandbox' };
}

export const CONFIG = Symbol('CONFIG');

/** Aceita "meuapp.onrender.com" (como o Render informa) e completa com https://. */
function comEsquema(url: string): string {
  return url.includes('://') ? url : `https://${url}`;
}
