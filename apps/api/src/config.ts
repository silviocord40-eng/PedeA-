import { Logger } from '@nestjs/common';

const logger = new Logger('Config');

export interface Config {
  /** postgres://... para PostgreSQL, ou pglite:<pasta> / pglite:memoria para o banco embutido. */
  databaseUrl: string;
  jwtSecret: string;
  /** Telefones (E.164) que entram como admin. */
  adminTelefones: string[];
  /** Endereço do app web, usado nos links dos QR Codes das mesas. */
  appUrl: string;
  /** Gateway de pagamento. Só "simulado" por enquanto, até a conta real ser aberta. */
  gatewayPagamento: 'simulado';
  /** "expo" envia notificações de verdade; "console" só mostra no terminal. */
  push: 'expo' | 'console';
  /** Token de acesso do Expo, se a conta exigir push com segurança extra. */
  expoAccessToken?: string;
}

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const producao = env.NODE_ENV === 'production';
  let jwtSecret = env.JWT_SECRET ?? '';
  if (!jwtSecret) {
    if (producao) throw new Error('JWT_SECRET é obrigatório em produção.');
    jwtSecret = 'segredo-de-desenvolvimento-nao-use-em-producao';
    logger.warn('JWT_SECRET não definido: usando um segredo de desenvolvimento.');
  }
  return {
    databaseUrl: env.DATABASE_URL ?? 'pglite:./.pglite',
    jwtSecret,
    adminTelefones: (env.ADMIN_TELEFONES ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    appUrl: (env.APP_URL ?? 'http://localhost:8081').replace(/\/$/, ''),
    gatewayPagamento: 'simulado',
    push: env.PUSH === 'expo' ? 'expo' : 'console',
    expoAccessToken: env.EXPO_ACCESS_TOKEN || undefined,
  };
}

export const CONFIG = Symbol('CONFIG');
