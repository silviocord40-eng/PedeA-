import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { codigosLogin, usuarios } from '../db/schema.js';
import { EnviadorSms } from './enviador-sms.js';
import { emitirToken } from './tokens.js';

export const VALIDADE_CODIGO_MS = 10 * 60 * 1000;
export const INTERVALO_REENVIO_MS = 60 * 1000;
export const MAX_TENTATIVAS = 5;

export type Usuario = typeof usuarios.$inferSelect;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly sms: EnviadorSms,
  ) {}

  private telefoneValido(entrada: string): string {
    const telefone = normalizarTelefone(entrada);
    if (!telefone) throw new BadRequestException('Informe um celular válido com DDD.');
    return telefone;
  }

  private hash(telefone: string, codigo: string): string {
    return createHmac('sha256', this.config.jwtSecret).update(`${telefone}:${codigo}`).digest('hex');
  }

  /** Gera um código de 6 dígitos e envia por SMS. */
  async solicitarCodigo(
    entrada: string,
  ): Promise<{ telefone: string; expiraEmSegundos: number; codigoDemo?: string }> {
    const telefone = this.telefoneValido(entrada);
    const agora = Date.now();

    const [recente] = await this.db
      .select({ id: codigosLogin.id })
      .from(codigosLogin)
      .where(and(eq(codigosLogin.telefone, telefone), gt(codigosLogin.criadoEm, new Date(agora - INTERVALO_REENVIO_MS))))
      .limit(1);
    if (recente) {
      throw new HttpException('Aguarde um minuto para pedir outro código.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const codigo = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.db.insert(codigosLogin).values({
      telefone,
      codigoHash: this.hash(telefone, codigo),
      expiraEm: new Date(agora + VALIDADE_CODIGO_MS),
    });
    await this.sms.enviar(telefone, `Seu código do PedeAí é ${codigo}. Ele vale por 10 minutos.`);
    return {
      telefone,
      expiraEmSegundos: VALIDADE_CODIGO_MS / 1000,
      ...(this.config.modoDemo ? { codigoDemo: codigo } : {}),
    };
  }

  /** Confere o código e devolve um token de acesso. Cria o usuário no primeiro acesso. */
  async entrar(entrada: string, codigo: string, nome?: string): Promise<{ token: string; usuario: Usuario }> {
    const telefone = this.telefoneValido(entrada);

    const [registro] = await this.db
      .select()
      .from(codigosLogin)
      .where(
        and(eq(codigosLogin.telefone, telefone), isNull(codigosLogin.usadoEm), gt(codigosLogin.expiraEm, new Date())),
      )
      .orderBy(desc(codigosLogin.criadoEm))
      .limit(1);

    if (!registro) throw new UnauthorizedException('Código vencido ou inexistente. Peça um novo código.');
    if (registro.tentativas >= MAX_TENTATIVAS) {
      throw new HttpException('Muitas tentativas. Peça um novo código.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const esperado = Buffer.from(registro.codigoHash, 'hex');
    const informado = Buffer.from(this.hash(telefone, codigo.trim()), 'hex');
    if (!timingSafeEqual(esperado, informado)) {
      await this.db
        .update(codigosLogin)
        .set({ tentativas: registro.tentativas + 1 })
        .where(eq(codigosLogin.id, registro.id));
      throw new UnauthorizedException('Código incorreto.');
    }

    let [usuario] = await this.db.select().from(usuarios).where(eq(usuarios.telefone, telefone)).limit(1);
    if (!usuario) {
      if (!nome) throw new BadRequestException('Primeiro acesso: informe seu nome.');
      [usuario] = await this.db
        .insert(usuarios)
        .values({ nome, telefone, papel: this.config.adminTelefones.includes(telefone) ? 'admin' : 'cliente' })
        .returning();
    } else if (this.config.adminTelefones.includes(telefone) && usuario.papel !== 'admin') {
      [usuario] = await this.db.update(usuarios).set({ papel: 'admin' }).where(eq(usuarios.id, usuario.id)).returning();
    }

    await this.db.update(codigosLogin).set({ usadoEm: new Date() }).where(eq(codigosLogin.id, registro.id));
    return { token: await emitirToken(usuario.id, this.config.jwtSecret), usuario };
  }
}
