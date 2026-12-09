import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { usuarios } from '../db/schema.js';
import type { Usuario } from './auth.service.js';
import { lerToken } from './tokens.js';

type Papel = Usuario['papel'];
const PAPEIS = 'papeis';

/** Restringe a rota a certos papéis (o admin sempre passa). */
export const Papeis = (...papeis: Papel[]) => SetMetadata(PAPEIS, papeis);

/** Exige um token válido e coloca o usuário em `request.usuario`. */
@Injectable()
export class AutenticadoGuard implements CanActivate {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const req = contexto.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; usuario?: Usuario }>();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException('Faça login para continuar.');

    const id = await lerToken(token, this.config.jwtSecret);
    if (!id) throw new UnauthorizedException('Sessão expirada. Faça login de novo.');

    const [usuario] = await this.db.select().from(usuarios).where(eq(usuarios.id, id)).limit(1);
    if (!usuario) throw new UnauthorizedException('Sessão expirada. Faça login de novo.');

    const papeis = this.reflector.getAllAndOverride<Papel[] | undefined>(PAPEIS, [
      contexto.getHandler(),
      contexto.getClass(),
    ]);
    if (papeis && usuario.papel !== 'admin' && !papeis.includes(usuario.papel)) {
      throw new ForbiddenException('Você não tem acesso a esta área.');
    }

    req.usuario = usuario;
    return true;
  }
}

export const UsuarioAtual = createParamDecorator(
  (_: unknown, contexto: ExecutionContext) => contexto.switchToHttp().getRequest<{ usuario: Usuario }>().usuario,
);
