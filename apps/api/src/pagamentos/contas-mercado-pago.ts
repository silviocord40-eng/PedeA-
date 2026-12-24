import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { cifrar, decifrar } from '../comum/segredo.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { contasMercadoPago, restaurantes } from '../db/schema.js';
import { ErroGateway } from './gateway.js';
import { ErroMercadoPago, MercadoPago, type TokensMercadoPago } from './mercado-pago.js';

/** O token vale 180 dias: renova com folga. */
const RENOVAR_ANTES_MS = 30 * 24 * 60 * 60 * 1000;

/** Conta do Mercado Pago de cada loja, conectada pelo dono. Os tokens ficam cifrados e são renovados sozinhos. */
@Injectable()
export class ContasMercadoPago {
  private readonly logger = new Logger('MercadoPago');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly mp: MercadoPago,
  ) {}

  async daLoja(restauranteId: string) {
    const [c] = await this.db
      .select()
      .from(contasMercadoPago)
      .where(eq(contasMercadoPago.restauranteId, restauranteId))
      .limit(1);
    return c ?? null;
  }

  /** Lojas que recebem nesta conta (a mesma conta pode ser de mais de uma loja). */
  async lojasDaConta(mpUserId: string): Promise<string[]> {
    const linhas = await this.db
      .select({ id: contasMercadoPago.restauranteId })
      .from(contasMercadoPago)
      .where(eq(contasMercadoPago.mpUserId, mpUserId));
    return linhas.map((l) => l.id);
  }

  /** Guarda a conta que o dono acabou de autorizar e liga o pagamento pelo app. */
  async salvar(restauranteId: string, tokens: TokensMercadoPago) {
    const mpUserId = String(tokens.user_id);
    const atual = await this.daLoja(restauranteId);
    // Trocar de conta direto perderia o acesso aos pagamentos feitos na anterior.
    if (atual && atual.mpUserId !== mpUserId)
      throw new ConflictException(
        'Esta loja já está ligada a outra conta do Mercado Pago. Desconecte a atual antes de trocar.',
      );
    const info = await this.mp.conta(tokens.access_token).catch(() => null);
    const valores = {
      mpUserId,
      ...this.colunas(tokens),
      teste: tokens.live_mode === undefined ? this.mp.teste : !tokens.live_mode,
      nome: info?.email ?? info?.nickname ?? null,
    };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(contasMercadoPago)
        .values({ restauranteId, ...valores })
        .onConflictDoUpdate({ target: contasMercadoPago.restauranteId, set: valores });
      // Lojas na mesma conta usam sempre o token mais novo.
      await tx.update(contasMercadoPago).set(this.colunas(tokens)).where(eq(contasMercadoPago.mpUserId, mpUserId));
      await tx
        .update(restaurantes)
        .set({ contaGateway: 'mercado_pago', ...(atual ? {} : { recebeOnline: true }) })
        .where(eq(restaurantes.id, restauranteId));
    });
  }

  async apagar(restauranteId: string) {
    await this.db.transaction(async (tx) => {
      await tx.delete(contasMercadoPago).where(eq(contasMercadoPago.restauranteId, restauranteId));
      await tx
        .update(restaurantes)
        .set({ contaGateway: null, recebeNaEntrega: true })
        .where(eq(restaurantes.id, restauranteId));
    });
  }

  /**
   * Faz uma chamada com o token da loja. Token perto de vencer ou recusado é renovado; se nem assim funcionar, o
   * pagamento pelo app sai do link até o dono conectar de novo.
   */
  async usar<T>(restauranteId: string, fazer: (token: string, mpUserId: string) => Promise<T>): Promise<T> {
    const conta = await this.daLoja(restauranteId);
    if (!conta) throw new ErroGateway('A loja não está ligada ao Mercado Pago.');
    let token = decifrar(this.config.jwtSecret, conta.accessToken);
    if (conta.expiraEm.getTime() - Date.now() < RENOVAR_ANTES_MS) {
      try {
        token = (await this.renovar(restauranteId, token)) ?? token;
      } catch (e) {
        // O token ainda pode valer: a chamada abaixo decide.
        this.logger.warn(`Token não renovado: ${(e as Error).message}`);
      }
    }
    try {
      return await fazer(token, conta.mpUserId);
    } catch (e) {
      if (!(e instanceof ErroMercadoPago) || e.status !== 401) throw e;
    }
    let novo: string | null = null;
    try {
      novo = await this.renovar(restauranteId, token);
    } catch (e) {
      this.logger.warn(`Mercado Pago recusou o acesso da loja ${restauranteId}: ${(e as Error).message}`);
      // Fora do ar não é acesso recusado.
      if (e instanceof ErroMercadoPago && e.status < 500) await this.perdeuAcesso(restauranteId);
    }
    if (!novo) throw new ErroGateway('O Mercado Pago recusou o acesso desta loja. O dono precisa conectar a conta de novo.');
    return fazer(novo, conta.mpUserId);
  }

  private async perdeuAcesso(restauranteId: string) {
    await this.db.transaction(async (tx) => {
      await tx
        .update(contasMercadoPago)
        .set({ reconectar: true })
        .where(eq(contasMercadoPago.restauranteId, restauranteId));
      await tx.update(restaurantes).set({ contaGateway: null }).where(eq(restaurantes.id, restauranteId));
    });
  }

  /** Renova uma vez só, mesmo com chamadas ao mesmo tempo ou várias lojas na mesma conta. */
  private async renovar(restauranteId: string, vencido: string): Promise<string | null> {
    const conta = await this.daLoja(restauranteId);
    if (!conta) return null;
    return this.db.transaction(async (tx) => {
      const [travada] = await tx
        .select()
        .from(contasMercadoPago)
        .where(eq(contasMercadoPago.mpUserId, conta.mpUserId))
        .orderBy(asc(contasMercadoPago.restauranteId))
        .for('update');
      if (!travada) return null;
      const atual = decifrar(this.config.jwtSecret, travada.accessToken);
      if (atual !== vencido) return atual;
      const tokens = await this.mp.renovar(decifrar(this.config.jwtSecret, travada.refreshToken));
      await tx.update(contasMercadoPago).set(this.colunas(tokens)).where(eq(contasMercadoPago.mpUserId, conta.mpUserId));
      return tokens.access_token;
    });
  }

  private colunas(t: TokensMercadoPago) {
    return {
      accessToken: cifrar(this.config.jwtSecret, t.access_token),
      refreshToken: cifrar(this.config.jwtSecret, t.refresh_token),
      expiraEm: new Date(Date.now() + t.expires_in * 1000),
      reconectar: false,
    };
  }
}
