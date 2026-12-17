import { jwtVerify, SignJWT } from 'jose';

const DURACAO = '30d';

/**
 * "telefone": sessão aberta só com o celular, sem código nem senha. Serve apenas para o cliente pedir
 * pelo link da loja; os dados já salvos aparecem mascarados (ver acesso.ts).
 */
export type Nivel = 'completo' | 'telefone' | 'telefone-novo';
// "telefone-novo": a conta foi criada nesta sessão, então os dados salvos são da própria pessoa.

export async function emitirToken(
  usuarioId: string,
  segredo: string,
  nivel: Nivel = 'completo',
): Promise<string> {
  return new SignJWT(nivel === 'completo' ? {} : { nivel })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(usuarioId)
    .setIssuedAt()
    .setExpirationTime(DURACAO)
    .sign(new TextEncoder().encode(segredo));
}

export interface TokenLido {
  id: string;
  nivel: Nivel;
  emitidoEm: Date;
}

/** Devolve quem é o dono do token, ou null se for inválido ou estiver vencido. */
export async function lerToken(
  token: string,
  segredo: string,
): Promise<TokenLido | null> {
  try {
    const { payload } = await jwtVerify(
      token,
      new TextEncoder().encode(segredo),
      { algorithms: ['HS256'] },
    );
    if (!payload.sub) return null;
    return {
      id: payload.sub,
      nivel:
        payload.nivel === 'telefone' || payload.nivel === 'telefone-novo'
          ? payload.nivel
          : 'completo',
      emitidoEm: new Date((payload.iat ?? 0) * 1000),
    };
  } catch {
    return null;
  }
}
