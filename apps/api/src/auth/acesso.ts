import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';

/**
 * Como o usuário entrou. Com `soTelefone`, ele só digitou o celular: pode pedir e acompanhar os pedidos
 * feitos nesta sessão, mas o que já estava salvo (endereço, pedidos antigos) aparece mascarado.
 */
export interface Acesso {
  soTelefone: boolean;
  /** A conta foi criada nesta sessão (primeiro acesso só com o celular). */
  cadastroNovo?: boolean;
  /** Quando a sessão começou: pedidos feitos depois disso são desta pessoa, com certeza. */
  desde: Date;
}

export const ACESSO_COMPLETO: Acesso = {
  soTelefone: false,
  desde: new Date(0),
};

export const AcessoAtual = createParamDecorator(
  (_: unknown, contexto: ExecutionContext): Acesso =>
    contexto.switchToHttp().getRequest<{ acesso?: Acesso }>().acesso ??
    ACESSO_COMPLETO,
);

/**
 * Os dados salvos ficam escondidos desta sessão? Não quando a conta foi criada nela mesma
 * (primeiro acesso): aí tudo o que existe foi a própria pessoa que digitou agora.
 */
export function dadosEscondidos(acesso: Acesso, _usuario?: unknown): boolean {
  return acesso.soTelefone && !acesso.cadastroNovo;
}

export const SO_TELEFONE = 'liberadoSoTelefone';

/** Marca as rotas que a sessão só com o celular pode usar: pedir pelo link e acompanhar o pedido. */
export const LiberadoSoTelefone = () => SetMetadata(SO_TELEFONE, true);

/** "Marina Souza Alves" → "Marina". */
export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? '';
}

/**
 * "R. Sete de Setembro, 100 - Centro, Vila Velha - ES, 29100-300" → "R. Sete de Setembro, 1** - Centro, Vila Velha - ES".
 * Dá para a pessoa reconhecer o próprio endereço, mas não para um estranho achar a casa.
 */
export function mascararEndereco(endereco: string): string {
  const semCep = endereco.replace(/,?\s*\d{5}-?\d{3}\b/, '').trim();
  const [rua = '', ...resto] = semCep.split(' - ');
  const ruaMascarada = rua.replace(
    /(\d)(\d*)/g,
    (_, primeiro: string, outros: string) =>
      primeiro + '*'.repeat(outros.length || 1),
  );
  return [ruaMascarada, ...resto].join(' - ');
}
