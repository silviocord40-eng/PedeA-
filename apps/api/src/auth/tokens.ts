import { jwtVerify, SignJWT } from 'jose';

const DURACAO = '30d';

export async function emitirToken(usuarioId: string, segredo: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(usuarioId)
    .setIssuedAt()
    .setExpirationTime(DURACAO)
    .sign(new TextEncoder().encode(segredo));
}

/** Devolve o id do usuário, ou null se o token for inválido ou estiver vencido. */
export async function lerToken(token: string, segredo: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(segredo), { algorithms: ['HS256'] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}
