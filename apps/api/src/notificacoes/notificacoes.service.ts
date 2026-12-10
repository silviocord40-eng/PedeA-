import { Inject, Injectable, Logger } from '@nestjs/common';
import type { StatusPedido } from '@pedeai/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { dispositivos, entregadores, pedidos, restaurantes, usuarios } from '../db/schema.js';
import { AvisosPedidos } from './avisos-pedidos.js';
import { EnviadorPush, type MensagemPush } from './enviador-push.js';

type Pedido = typeof pedidos.$inferSelect;

const PARA_O_CLIENTE: Partial<Record<StatusPedido, (numero: string, extra: string) => string>> = {
  aceito: (n) => `O restaurante aceitou o pedido #${n}.`,
  em_preparo: (n) => `O pedido #${n} está em preparo.`,
  pronto: (n) => `O pedido #${n} está pronto e logo sai para entrega.`,
  em_rota: (n, entregador) =>
    `O pedido #${n} saiu para entrega${entregador ? ` com ${entregador}` : ''}. Acompanhe no mapa.`,
  entregue: (n) => `Pedido #${n} entregue. Bom apetite!`,
  recusado: (n) => `O restaurante não pôde aceitar o pedido #${n}. O valor volta para você.`,
};

/** Textos que mudam quando o cliente vai buscar na loja. */
const NA_RETIRADA: Partial<Record<StatusPedido, (numero: string) => string>> = {
  pronto: (n) => `O pedido #${n} está pronto. Pode vir retirar na loja!`,
  entregue: (n) => `Pedido #${n} retirado. Bom apetite!`,
};

/** Quem recebe cada aviso. Uma falha aqui nunca derruba o pedido. */
@Injectable()
export class NotificacoesService {
  private readonly logger = new Logger('Notificacoes');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly push: EnviadorPush,
    private readonly avisos: AvisosPedidos,
  ) {}

  async registrar(usuarioId: string, token: string, plataforma: string) {
    await this.db
      .insert(dispositivos)
      .values({ usuarioId, token, plataforma })
      .onConflictDoUpdate({ target: dispositivos.token, set: { usuarioId, plataforma } });
  }

  async remover(usuarioId: string, token: string) {
    await this.db.delete(dispositivos).where(and(eq(dispositivos.token, token), eq(dispositivos.usuarioId, usuarioId)));
  }

  /** Mudança no pedido que não é de status (ex.: troca de garçom): só atualiza os painéis abertos. */
  aoMudarPedido(pedido: Pick<Pedido, 'id' | 'restauranteId'>) {
    this.avisos.emitir(pedido.restauranteId, pedido.id);
  }

  /** O cliente da mesa pediu, pelo QR Code, para fechar a comanda: atualiza os painéis e avisa o dono. */
  aoPedirFechamento(dados: { restauranteId: string; pedidoId: string; mesa: string; totalCentavos: number; forma: string | null }) {
    this.avisos.emitir(dados.restauranteId, dados.pedidoId);
    this.db
      .select({ donoId: restaurantes.donoId })
      .from(restaurantes)
      .where(eq(restaurantes.id, dados.restauranteId))
      .then(([loja]) =>
        loja
          ? this.enviarPara([loja.donoId], {
              titulo: `Mesa ${dados.mesa} pediu para fechar a comanda`,
              corpo: `Total: R$ ${(dados.totalCentavos / 100).toFixed(2).replace('.', ',')}${
                dados.forma ? ` · vai pagar com ${ROTULO_FORMA[dados.forma] ?? dados.forma}` : ''
              }`,
              dados: { tela: 'restaurante/caixa' },
            })
          : undefined,
      )
      .catch((e) => this.logger.warn(`Falha ao notificar: ${e}`));
  }

  /** Chamado depois de cada mudança de status (e quando nasce um pedido de mesa). */
  aoMudarStatus(pedido: Pedido, para: StatusPedido) {
    this.avisos.emitir(pedido.restauranteId, pedido.id);
    this.avisar(pedido, para).catch((e) => this.logger.warn(`Falha ao notificar: ${e}`));
  }

  private async avisar(pedido: Pedido, para: StatusPedido) {
    const numero = pedido.id.slice(0, 4).toUpperCase();

    // Pedido novo chegou para o restaurante: pago pelo app depois de pago; mesa e pagamento na entrega, na hora.
    if (para === 'pago' || para === 'recebido') {
      const [loja] = await this.db
        .select({ donoId: restaurantes.donoId })
        .from(restaurantes)
        .where(eq(restaurantes.id, pedido.restauranteId));
      if (loja)
        await this.enviarPara([loja.donoId], {
          titulo: `Pedido novo #${numero}`,
          corpo:
            pedido.modo === 'mesa'
              ? 'Pedido feito na mesa pelo QR Code.'
              : (pedido.modo === 'retirada'
                  ? 'O cliente vai retirar na loja.'
                  : `Delivery para ${pedido.enderecoEntrega ?? ''}`) +
                ({
                  dinheiro: ' Pagamento em dinheiro.',
                  debito: ' Pagamento no débito (levar maquininha).',
                  credito_entrega: ' Pagamento no crédito (levar maquininha).',
                  pix_entrega: ' Pagamento por Pix na hora.',
                }[pedido.formaPagamento as string] ?? ''),
          dados: { tela: 'restaurante/pedidos', pedidoId: pedido.id },
        });
      return;
    }

    let nomeEntregador = '';
    if (para === 'em_rota' && pedido.entregadorId) {
      const [e] = await this.db.select().from(entregadores).where(eq(entregadores.id, pedido.entregadorId));
      if (e) {
        nomeEntregador = e.nome;
        const [u] = await this.db.select({ id: usuarios.id }).from(usuarios).where(eq(usuarios.telefone, e.telefone));
        if (u)
          await this.enviarPara([u.id], {
            titulo: `Nova entrega #${numero}`,
            corpo: pedido.enderecoEntrega ?? 'Abra o app para ver o endereço.',
            dados: { tela: 'entregador', pedidoId: pedido.id },
          });
      }
    }

    const texto = (pedido.modo === 'retirada' ? NA_RETIRADA[para] : undefined) ?? PARA_O_CLIENTE[para];
    if (pedido.modo !== 'mesa' && pedido.clienteId && texto) {
      await this.enviarPara([pedido.clienteId], {
        titulo: 'PedeAí',
        corpo: texto(numero, nomeEntregador),
        dados: { tela: 'pedido', pedidoId: pedido.id },
      });
    }
  }

  private async enviarPara(usuarioIds: string[], mensagem: MensagemPush) {
    const lista = await this.db
      .select({ token: dispositivos.token })
      .from(dispositivos)
      .where(inArray(dispositivos.usuarioId, usuarioIds));
    if (lista.length)
      await this.push.enviar(
        lista.map((d) => d.token),
        mensagem,
      );
  }
}

const ROTULO_FORMA: Record<string, string> = { dinheiro: 'dinheiro', debito: 'débito', credito: 'crédito', pix: 'Pix' };
