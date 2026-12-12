import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { diaDaComanda, diferencasDoCaixa, FORMAS_CONFERIDAS, type FormaConferida } from '@pedeai/shared';
import { and, desc, eq, gte, isNotNull, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DB, type Db } from '../db/db.js';
import { caixas, comandas, restaurantes, usuarios } from '../db/schema.js';

type Caixa = typeof caixas.$inferSelect;
const FUSO_MS = 3 * 60 * 60 * 1000;

/** O que deveria estar no caixa: o fundo de troco mais o que as comandas do turno receberam, por forma. */
export interface Esperado {
  dinheiro: number;
  debito: number;
  credito: number;
  pix: number;
  /** Pago pelo app: não passa pelo caixa, só aparece como informação. */
  app: number;
  /** Comandas fechadas sem dizer a forma (ex.: conta de mesa antiga). */
  naoInformada: number;
  /** Só o que as comandas receberam (sem o fundo de troco). */
  vendasCentavos: number;
  trocoCentavos: number;
  comandas: number;
}
export type Contado = Partial<Record<FormaConferida, number | null>>;

const abriu = alias(usuarios, 'abriu');
const fechou = alias(usuarios, 'fechou');

/**
 * Abertura e fechamento do caixa (turno). Abre com o fundo de troco; as comandas fechadas enquanto ele
 * está aberto entram nele. No fechamento, o caixa conta o dinheiro (e confere as maquininhas e o Pix)
 * e o app mostra a diferença para o esperado.
 */
@Injectable()
export class CaixaService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Caixa aberto agora (com o esperado até aqui) e os últimos fechamentos. */
  async situacao(restauranteId: string) {
    const [aberto] = await this.lista(restauranteId, true);
    const abertas = await this.db
      .select({ id: comandas.id })
      .from(comandas)
      .where(and(eq(comandas.restauranteId, restauranteId), eq(comandas.situacao, 'aberta')))
      .limit(1);
    const [loja] = await this.db
      .select({ nome: restaurantes.nome })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId))
      .limit(1);
    return {
      /** Nome da loja, para o cabeçalho do fechamento impresso. */
      restauranteNome: loja?.nome ?? null,
      aberto: aberto ? { ...aberto, esperado: await this.calcularEsperado(aberto) } : null,
      temComandasAbertas: abertas.length > 0,
      fechamentos: await this.lista(restauranteId, false),
    };
  }

  /** Abre o caixa com o fundo de troco. Comandas recebidas hoje sem caixa aberto entram neste. */
  async abrir(restauranteId: string, usuarioId: string, valorInicialCentavos: number) {
    const [ultimo] = await this.db
      .select({ fechadoEm: caixas.fechadoEm })
      .from(caixas)
      .where(and(eq(caixas.restauranteId, restauranteId), isNotNull(caixas.fechadoEm)))
      .orderBy(desc(caixas.fechadoEm))
      .limit(1);
    const inicioDeHoje = new Date(Date.parse(`${diaDaComanda()}T00:00:00Z`) + FUSO_MS);
    const desde = ultimo?.fechadoEm && ultimo.fechadoEm > inicioDeHoje ? ultimo.fechadoEm : inicioDeHoje;

    const caixa = await this.db.transaction(async (tx) => {
      const [novo] = await tx
        .insert(caixas)
        .values({ restauranteId, valorInicialCentavos, abertoPor: usuarioId })
        .onConflictDoNothing()
        .returning();
      if (!novo) throw new ConflictException('O caixa já está aberto. Feche o caixa atual antes de abrir outro.');
      await tx
        .update(comandas)
        .set({ caixaId: novo.id })
        .where(
          and(
            eq(comandas.restauranteId, restauranteId),
            eq(comandas.situacao, 'fechada'),
            isNull(comandas.caixaId),
            gte(comandas.fechadaEm, desde),
          ),
        );
      return novo;
    });
    return { ...this.publicar(caixa), esperado: await this.calcularEsperado(caixa) };
  }

  /**
   * Fecha o caixa com a contagem. Dinheiro é obrigatório (o que está na gaveta, com o fundo de troco);
   * débito, crédito e Pix são opcionais (o total da maquininha e do extrato).
   */
  async fechar(restauranteId: string, usuarioId: string, contado: Contado, observacao: string | null) {
    if (contado.dinheiro == null) throw new BadRequestException('Conte o dinheiro da gaveta e informe o valor.');
    const [caixa] = await this.db
      .select()
      .from(caixas)
      .where(and(eq(caixas.restauranteId, restauranteId), isNull(caixas.fechadoEm)))
      .limit(1);
    if (!caixa) throw new ConflictException('O caixa não está aberto.');
    const esperado = await this.calcularEsperado(caixa);
    const contagem = Object.fromEntries(FORMAS_CONFERIDAS.map((f) => [f, contado[f] ?? null]));
    const [fechado] = await this.db
      .update(caixas)
      .set({
        fechadoEm: new Date(),
        fechadoPor: usuarioId,
        esperado: { ...esperado },
        contado: contagem,
        observacao,
      })
      .where(and(eq(caixas.id, caixa.id), isNull(caixas.fechadoEm)))
      .returning();
    if (!fechado) throw new ConflictException('O caixa mudou enquanto você mexia nele. Atualize a tela.');
    const [comNomes] = await this.lista(restauranteId, false, fechado.id);
    return comNomes;
  }

  private async calcularEsperado(caixa: Pick<Caixa, 'id' | 'valorInicialCentavos'>): Promise<Esperado> {
    const lista = await this.db
      .select({ forma: comandas.forma, valor: comandas.valorCentavos, troco: comandas.trocoCentavos })
      .from(comandas)
      .where(and(eq(comandas.caixaId, caixa.id), eq(comandas.situacao, 'fechada')));
    const e: Esperado = {
      dinheiro: caixa.valorInicialCentavos,
      debito: 0,
      credito: 0,
      pix: 0,
      app: 0,
      naoInformada: 0,
      vendasCentavos: 0,
      trocoCentavos: 0,
      comandas: lista.length,
    };
    for (const c of lista) {
      if (c.forma) e[c.forma] += c.valor;
      else e.naoInformada += c.valor;
      e.vendasCentavos += c.valor;
      e.trocoCentavos += c.troco ?? 0;
    }
    return e;
  }

  /** Caixas com o nome de quem abriu e fechou; os fechados vêm com a diferença. */
  private async lista(restauranteId: string, abertos: boolean, id?: string) {
    const linhas = await this.db
      .select({ caixa: caixas, abertoPorNome: abriu.nome, fechadoPorNome: fechou.nome })
      .from(caixas)
      .leftJoin(abriu, eq(abriu.id, caixas.abertoPor))
      .leftJoin(fechou, eq(fechou.id, caixas.fechadoPor))
      .where(
        and(
          eq(caixas.restauranteId, restauranteId),
          abertos ? isNull(caixas.fechadoEm) : isNotNull(caixas.fechadoEm),
          ...(id ? [eq(caixas.id, id)] : []),
        ),
      )
      .orderBy(desc(caixas.abertoEm))
      .limit(30);
    return linhas.map(({ caixa, abertoPorNome, fechadoPorNome }) => {
      const esperado = caixa.esperado as Esperado | null;
      const contado = caixa.contado as Contado | null;
      return {
        ...this.publicar(caixa),
        abertoPorNome,
        fechadoPorNome,
        esperado: { ...esperado },
        contado,
        diferenca: esperado && contado ? diferencasDoCaixa(esperado, contado) : null,
      };
    });
  }

  private publicar(c: Caixa) {
    const { restauranteId: _r, abertoPor: _a, fechadoPor: _f, esperado: _e, contado: _c, ...resto } = c;
    return resto;
  }
}
