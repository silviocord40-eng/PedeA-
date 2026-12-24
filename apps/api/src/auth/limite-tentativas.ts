import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { catchError, type Observable, tap, throwError } from 'rxjs';

const JANELA_MS = 15 * 60 * 1000;
/**
 * Quantas vezes o mesmo endereço de internet pode, em 15 minutos. Os números são folgados porque num restaurante
 * muita gente usa o mesmo Wi-Fi: a trava é para robô, não para quem errou a senha.
 */
export const LIMITES = {
  /** Senha ou código errado. */
  erros: 30,
  /** Códigos por SMS pedidos (cada um tem custo). */
  codigos: 30,
  /** Entrar só com o celular. */
  telefone: 60,
};
type Tipo = keyof typeof LIMITES;

/**
 * Trava quem tenta adivinhar senhas ou códigos trocando de celular a cada tentativa. Completa a trava por conta
 * (5 erros de senha) e por código (5 erros), que não pegam esse caso. Fica na memória: reiniciar a API zera.
 */
@Injectable()
export class LimiteDeTentativas implements NestInterceptor {
  private readonly usos = new Map<string, { quantos: number; ate: number }>();

  intercept(contexto: ExecutionContext, proximo: CallHandler): Observable<unknown> {
    const req = contexto.switchToHttp().getRequest<Request>();
    const ip = req.method === 'GET' ? null : ipDe(req);
    if (!ip) return proximo.handle();
    const rota = req.path.split('/').pop();
    const contado: Tipo | null = rota === 'codigo' ? 'codigos' : rota === 'telefone' ? 'telefone' : null;
    if (this.passou(ip, contado ?? 'erros')) {
      throw new HttpException(
        'Muitas tentativas a partir desta internet. Espere 15 minutos e tente de novo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return proximo.handle().pipe(
      tap(() => {
        if (contado) this.contar(ip, contado);
      }),
      catchError((e: unknown) => {
        if (e instanceof HttpException && e.getStatus() === 401) this.contar(ip, 'erros');
        return throwError(() => e);
      }),
    );
  }

  private passou(ip: string, tipo: Tipo): boolean {
    const uso = this.usos.get(`${tipo}:${ip}`);
    return !!uso && uso.ate > Date.now() && uso.quantos >= LIMITES[tipo];
  }

  private contar(ip: string, tipo: Tipo) {
    const agora = Date.now();
    if (this.usos.size > 10_000) for (const [c, u] of this.usos) if (u.ate <= agora) this.usos.delete(c);
    const chave = `${tipo}:${ip}`;
    const uso = this.usos.get(chave);
    if (uso && uso.ate > agora) uso.quantos += 1;
    else this.usos.set(chave, { quantos: 1, ate: agora + JANELA_MS });
  }
}

/**
 * Endereço de internet de quem chamou. Na hospedagem, a conexão chega por servidores do caminho: o endereço real vem
 * no CF-Connecting-IP (a Cloudflare, que fica na frente do Render, não deixa o visitante escolher o valor) ou no
 * começo do X-Forwarded-For. Chamada da própria máquina, sem nada disso, não tem limite.
 */
export function ipDe(req: Pick<Request, 'headers' | 'socket'>): string | null {
  const texto = (nome: string) => {
    const valor = req.headers[nome];
    return (Array.isArray(valor) ? valor[0] : valor)?.split(',')[0]?.trim() || null;
  };
  const daHospedagem = texto('cf-connecting-ip') ?? texto('x-forwarded-for');
  if (daHospedagem) return daHospedagem.slice(0, 64);
  const direto = req.socket.remoteAddress ?? null;
  return !direto || /^(::1|(::ffff:)?127\.)/.test(direto) ? null : direto;
}
