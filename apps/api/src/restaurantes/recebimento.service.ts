import { BadRequestException, ConflictException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { and, count, eq, gt, inArray } from 'drizzle-orm';
import { assinar, assinaturaValida } from '../comum/segredo.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { pagamentos, pedidos, restaurantes } from '../db/schema.js';
import { ContasMercadoPago } from '../pagamentos/contas-mercado-pago.js';
import { formasDaLoja, podeReceberOnline } from '../pagamentos/formas-da-loja.js';
import { COBRANCA_ENCERRA_MS } from '../pagamentos/gateway-mercado-pago.js';
import { GatewayPagamento } from '../pagamentos/gateway.js';
import { ErroMercadoPago, MercadoPago } from '../pagamentos/mercado-pago.js';

const FINALIDADE_STATE = 'mercado-pago-state';
const STATE_VALE_MS = 30 * 60 * 1000;

/**
 * Pagamentos, em Minha loja: como o cliente paga, e a conta do Mercado Pago da loja, para onde vai direto o dinheiro
 * dos pedidos pagos pelo app.
 */
@Injectable()
export class RecebimentoService {
  private readonly logger = new Logger('Recebimento');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly gateway: GatewayPagamento,
    private readonly mp: MercadoPago,
    private readonly contas: ContasMercadoPago,
  ) {}

  async situacao(restauranteId: string) {
    const [r, conta, estornos] = await Promise.all([
      this.buscar(restauranteId),
      this.contas.daLoja(restauranteId),
      this.estornosPendentes(restauranteId),
    ]);
    return {
      /** Já recebe pagamentos pelo app. */
      ativo: !!conta && !conta.reconectar,
      /** false = pagamentos simulados: o app aceita Pix e cartão de teste mesmo sem conta. */
      exigeConta: this.gateway.exigeContaRecebedor,
      /** O PedeAí já tem as chaves do Mercado Pago: dá para conectar. */
      disponivel: this.mp.disponivel,
      conta: conta && {
        nome: conta.nome,
        teste: conta.teste,
        precisaReconectar: conta.reconectar,
        conectadaEm: conta.criadoEm,
      },
      /** Como o cliente pode pagar hoje: { online, naEntrega }. */
      formas: formasDaLoja(r, this.gateway),
      /** Devoluções a clientes que o gateway ainda não concluiu. */
      estornosPendentes: estornos,
    };
  }

  /** O dono liga e desliga as formas de receber; pelo menos uma fica ligada. */
  async escolherFormas(restauranteId: string, escolha: { online?: boolean; naEntrega?: boolean }) {
    const r = await this.buscar(restauranteId);
    const atuais = formasDaLoja(r, this.gateway);
    const online = escolha.online ?? atuais.online;
    const naEntrega = escolha.naEntrega ?? atuais.naEntrega;
    if (online && !podeReceberOnline(r, this.gateway))
      throw new ConflictException('Conecte o Mercado Pago antes de ligar o pagamento pelo app.');
    if (!online && !naEntrega) throw new BadRequestException('Deixe pelo menos uma forma de pagamento ligada.');
    await this.db
      .update(restaurantes)
      .set({ recebeOnline: online, recebeNaEntrega: naEntrega })
      .where(eq(restaurantes.id, restauranteId));
    return this.situacao(restauranteId);
  }

  /** Endereço do Mercado Pago em que o dono autoriza a conta da loja. O "state" volta assinado e preso à loja. */
  conectar(restauranteId: string) {
    if (!this.mp.disponivel) throw new ServiceUnavailableException('O pagamento pelo app ainda não está pronto.');
    const valor = `${restauranteId}.${Date.now() + STATE_VALE_MS}`;
    const state = `${valor}.${assinar(this.config.jwtSecret, FINALIDADE_STATE, valor)}`;
    return { url: this.mp.urlAutorizacao(state, this.retorno()) };
  }

  /** O dono voltou do Mercado Pago com a conta autorizada: troca o código pelo acesso. */
  async concluir(restauranteId: string, codigo: string, state: string) {
    const [loja, expira, assinatura] = state.split('.');
    const valido =
      loja === restauranteId &&
      !!assinatura &&
      assinaturaValida(this.config.jwtSecret, FINALIDADE_STATE, `${loja}.${expira}`, assinatura) &&
      Number(expira) > Date.now();
    if (!valido) throw new BadRequestException('A conexão expirou. Tente conectar de novo.');
    try {
      await this.contas.salvar(restauranteId, await this.mp.trocarCodigo(codigo, this.retorno()));
    } catch (e) {
      if (!(e instanceof ErroMercadoPago)) throw e;
      this.logger.error(`Conexão recusada: ${e.message}`);
      throw new BadRequestException('O Mercado Pago não confirmou a conexão. Tente conectar de novo.');
    }
    return this.situacao(restauranteId);
  }

  /** Desliga o pagamento pelo app. O que já foi pago continua na conta da loja, e o cliente volta a pagar na entrega. */
  async desconectar(restauranteId: string) {
    if ((await this.estornosPendentes(restauranteId)).length)
      throw new ConflictException('Há devolução a cliente ainda não concluída. Resolva antes de desconectar.');
    // Sem a conta não dá para saber se quem está na página de pagamento pagou.
    const [{ abertas }] = await this.db
      .select({ abertas: count() })
      .from(pagamentos)
      .innerJoin(pedidos, eq(pagamentos.pedidoId, pedidos.id))
      .where(
        and(
          eq(pedidos.restauranteId, restauranteId),
          eq(pedidos.status, 'aguardando_pagamento'),
          eq(pagamentos.gateway, 'mercado_pago'),
          gt(pagamentos.criadoEm, new Date(Date.now() - COBRANCA_ENCERRA_MS)),
        ),
      );
    if (abertas)
      throw new ConflictException(
        'Há cliente com um pagamento em aberto. Desligue "Pagar pelo app" e desconecte daqui a 2 horas.',
      );
    await this.contas.apagar(restauranteId);
    return this.situacao(restauranteId);
  }

  private async estornosPendentes(restauranteId: string) {
    const linhas = await this.db
      .select({ pedidoId: pedidos.id, valorCentavos: pagamentos.valorCentavos, motivo: pagamentos.estornoErro })
      .from(pagamentos)
      .innerJoin(pedidos, eq(pagamentos.pedidoId, pedidos.id))
      .where(and(eq(pedidos.restauranteId, restauranteId), inArray(pagamentos.status, ['estorno_pendente'])));
    return linhas.map(({ pedidoId, ...l }) => ({ ...l, numero: pedidoId.slice(0, 4).toUpperCase() }));
  }

  /** Página do app para onde o Mercado Pago devolve o dono. Precisa estar cadastrada na aplicação do PedeAí lá. */
  private retorno() {
    return `${this.config.appUrl}/restaurante/mercado-pago`;
  }

  private async buscar(restauranteId: string) {
    const [r] = await this.db.select().from(restaurantes).where(eq(restaurantes.id, restauranteId)).limit(1);
    return r!;
  }
}
