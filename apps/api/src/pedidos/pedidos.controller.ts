import {
  type Acesso,
  AcessoAtual,
  LiberadoSoTelefone,
} from '../auth/acesso.js';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import {
  defer,
  from,
  interval,
  map,
  merge,
  type Observable,
  switchMap,
} from 'rxjs';
import {
  FORMAS_PAGAMENTO,
  pagaNaEntrega,
  STATUS_DA_COZINHA,
  type StatusPedido,
} from '@pedeai/shared';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { lerForma } from '../comandas/comandas.controller.js';
import {
  booleanoOpcional,
  inteiroAnulavel,
  inteiroObrigatorio,
  lerCpf,
  pontoOpcional,
  textoObrigatorio,
  textoOpcional,
} from '../comum/validar.js';
import type { FormaPagamento } from '../pagamentos/gateway.js';
import { AvisosPedidos } from '../notificacoes/avisos-pedidos.js';
import { diaDeBrasilia, PedidosService } from './pedidos.service.js';
import type { ItemSolicitado } from './precificar.js';

function lerItens(corpo: unknown): ItemSolicitado[] {
  const itens = (corpo as Record<string, unknown> | null | undefined)?.itens;
  if (!Array.isArray(itens) || itens.length === 0)
    throw new BadRequestException('O pedido está vazio.');
  return itens.map((i: Record<string, unknown>) => {
    if (typeof i?.itemId !== 'string')
      throw new BadRequestException('Item do pedido sem itemId.');
    const adicionais = i.adicionais ?? [];
    if (
      !Array.isArray(adicionais) ||
      adicionais.some((a) => typeof a !== 'string')
    ) {
      throw new BadRequestException('Adicionais devem ser uma lista de ids.');
    }
    return {
      itemId: i.itemId,
      quantidade: typeof i.quantidade === 'number' ? i.quantidade : 1,
      adicionais: adicionais as string[],
      observacao:
        typeof i.observacao === 'string'
          ? i.observacao.slice(0, 200)
          : undefined,
    };
  });
}

/**
 * Programa de fidelidade: ids dos produtos em que o cliente quer usar o brinde agora.
 * Ausente = usa todos os brindes que couberem no pedido; [] = guarda os brindes para depois.
 */
function lerUsarBrindes(corpo: unknown): string[] | undefined {
  const lista = (corpo as Record<string, unknown> | null | undefined)
    ?.usarBrindes;
  if (lista === undefined || lista === null) return undefined;
  if (!Array.isArray(lista) || lista.some((id) => typeof id !== 'string')) {
    throw new BadRequestException(
      'usarBrindes deve ser uma lista de ids de produtos.',
    );
  }
  return lista as string[];
}

/** Motivo de recusar, cancelar ou excluir um pedido: obrigatório, em poucas palavras. */
function lerMotivo(corpo: unknown): string {
  const motivo = textoOpcional(corpo, 'motivo');
  if (!motivo || motivo.length < 3)
    throw new BadRequestException('Informe o motivo. Se o app não perguntou, atualize a página e tente de novo.');
  return motivo.slice(0, 300);
}

const STATUS_DO_RESTAURANTE: StatusPedido[] = [
  'aceito',
  'recusado',
  'em_preparo',
  'pronto',
  'entregue',
  'servido',
  'cancelado',
];

/** Pedidos de delivery do cliente logado. */
@Controller('pedidos')
@UseGuards(AutenticadoGuard)
@LiberadoSoTelefone()
export class ClientePedidosController {
  constructor(
    private readonly pedidos: PedidosService,
    private readonly avisos: AvisosPedidos,
  ) {}

  @Post()
  criar(
    @UsuarioAtual() u: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Body() corpo: unknown,
  ) {
    const forma = textoObrigatorio(
      corpo,
      'formaPagamento',
      'a forma de pagamento',
    );
    if (!(FORMAS_PAGAMENTO as readonly string[]).includes(forma)) {
      throw new BadRequestException(
        `Forma de pagamento deve ser uma destas: ${FORMAS_PAGAMENTO.join(', ')}.`,
      );
    }
    return this.pedidos.criarDelivery(
      u,
      {
        restauranteId: textoObrigatorio(
          corpo,
          'restauranteId',
          'o restaurante',
        ),
        itens: lerItens(corpo),
        // "tipo": "entrega" (padrão) ou "retirada" (o cliente busca na loja).
        retirada: lerTipo(corpo) === 'retirada',
        endereco: textoOpcional(corpo, 'endereco') ?? null,
        complemento: textoOpcional(corpo, 'complemento') ?? null,
        ponto: pontoOpcional(corpo),
        nome: textoOpcional(corpo, 'nome'),
        formaPagamento: forma as FormaPagamento,
        trocoParaCentavos: inteiroAnulavel(
          corpo,
          'trocoParaCentavos',
          'O troco',
          1,
        ),
        observacao: textoOpcional(corpo, 'observacao'),
        usarEnderecoSalvo:
          (corpo as Record<string, unknown> | null)?.usarEnderecoSalvo === true,
        // O cliente disse que não está em casa: o endereço vale só para este pedido.
        foraDeCasa:
          (corpo as Record<string, unknown> | null)?.foraDeCasa === true,
        usarBrindes: lerUsarBrindes(corpo),
        cpf: lerCpf(corpo),
      },
      acesso,
    );
  }

  /** Antes de pagar: quanto custa a entrega neste endereço, ou 409 se ele fica fora da área do restaurante. */
  @Post('cotar-entrega')
  @HttpCode(200)
  cotarEntrega(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.pedidos.cotarEntrega(u, {
      restauranteId: textoObrigatorio(corpo, 'restauranteId', 'o restaurante'),
      endereco: textoOpcional(corpo, 'endereco') ?? null,
      ponto: pontoOpcional(corpo),
      usarEnderecoSalvo:
        (corpo as Record<string, unknown> | null)?.usarEnderecoSalvo === true,
    });
  }

  @Get()
  listar(@UsuarioAtual() u: Usuario, @AcessoAtual() acesso: Acesso) {
    return this.pedidos.listarDoCliente(u, acesso);
  }

  /**
   * Telas do cliente em tempo real (Server-Sent Events): um evento "pedido" com { pedidoId, restauranteId }
   * a cada pedido novo ou mudança de status dos pedidos dele, e um "ping" a cada 25 segundos.
   * Com ele, o acompanhamento do pedido e o cartão de fidelidade se atualizam sozinhos.
   */
  @Sse('ao-vivo')
  aoVivo(@UsuarioAtual() u: Usuario): Observable<{ type: string; data: unknown }> {
    return merge(
      this.avisos.doCliente(u.id).pipe(map((data) => ({ type: 'pedido', data }))),
      interval(25_000).pipe(map(() => ({ type: 'ping', data: {} }))),
    );
  }

  @Get(':id')
  ver(
    @UsuarioAtual() u: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Param('id') id: string,
  ) {
    return this.pedidos.doCliente(u, id, acesso);
  }

  @Get(':id/pagamento')
  pagamento(
    @UsuarioAtual() u: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Param('id') id: string,
  ) {
    return this.pedidos.pagamentoDoPedido(u, id, acesso);
  }

  /** Ex.: { "nota": 9, "observacao": "Chegou quentinho" }. Nota de 0 a 10; só depois que o pedido chega. */
  @Post(':id/avaliacao')
  @HttpCode(200)
  avaliar(
    @UsuarioAtual() u: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    const nota = inteiroObrigatorio(corpo, 'nota', 'A nota');
    if (nota > 10) throw new BadRequestException('A nota vai de 0 a 10.');
    const observacao =
      textoOpcional(corpo, 'observacao')?.slice(0, 500) || null;
    return this.pedidos.avaliarComoCliente(u, id, { nota, observacao }, acesso);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  cancelar(
    @UsuarioAtual() u: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Param('id') id: string,
  ) {
    return this.pedidos.cancelarComoCliente(u, id, acesso);
  }
}

function validarDia(dia: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(Date.parse(`${dia}T00:00:00Z`)))
    throw new BadRequestException('O dia deve estar no formato AAAA-MM-DD.');
}

/** Painel de pedidos e mesas do restaurante. */
@Controller('restaurantes/meu')
@UseGuards(AutenticadoGuard)
export class RestaurantePedidosController {
  constructor(
    private readonly pedidos: PedidosService,
    private readonly cardapio: CardapioService,
    private readonly avisos: AvisosPedidos,
  ) {}

  /**
   * Painel em tempo real (Server-Sent Events): um evento "pedido" com { pedidoId } a cada pedido novo
   * ou mudança, e um "ping" a cada 25 segundos para a conexão não cair.
   */
  @Sse('pedidos/ao-vivo')
  aoVivo(
    @UsuarioAtual() u: Usuario,
  ): Observable<{ type: string; data: unknown }> {
    return defer(() =>
      from(this.cardapio.restauranteDoDono(u.id, 'pedidos', 'cozinha')),
    ).pipe(
      switchMap((restauranteId) =>
        merge(
          this.avisos
            .doRestaurante(restauranteId)
            .pipe(map((pedidoId) => ({ type: 'pedido', data: { pedidoId } }))),
          interval(25_000).pipe(map(() => ({ type: 'ping', data: {} }))),
        ),
      ),
    );
  }

  /**
   * Sem filtro, os em andamento. ?dia=hoje ou ?dia=2026-12-26: todos os do dia, e hoje inclui os de dias anteriores
   * que ainda não terminaram. "hoje" é decidido aqui, para não depender do relógio do aparelho.
   */
  @Get('pedidos')
  async listar(
    @UsuarioAtual() u: Usuario,
    @Query('todos') todos?: string,
    @Query('dia') dia?: string,
  ) {
    if (dia && dia !== 'hoje') validarDia(dia);
    const restauranteId = await this.cardapio.restauranteDoDono(
      u.id,
      'pedidos',
      'cozinha',
    );
    const lista = dia
      ? await this.pedidos.listarDoDia(
          restauranteId,
          dia === 'hoje' ? diaDeBrasilia(new Date()) : dia,
        )
      : await this.pedidos.listarDoRestaurante(restauranteId, todos !== 'sim');
    // Quem tem só o painel da cozinha vê apenas o que a cozinha tem para fazer: a produzir e em produção.
    const acesso = await this.cardapio.acesso(u.id);
    if (acesso && !acesso.dono && !acesso.areas.includes('pedidos'))
      return lista.filter(
        (p) => p.status === 'aceito' || p.status === 'em_preparo',
      );
    return lista;
  }

  /**
   * Entregas do dia (padrão: hoje), com quem levou cada uma. Só o dono vê todas;
   * cada entregador vê as dele em /entregador/entregas. Ex.: ?dia=2026-12-12.
   */
  @Get('entregas')
  async entregas(@UsuarioAtual() u: Usuario, @Query('dia') dia?: string) {
    if (dia) validarDia(dia);
    return this.pedidos.entregasDoRestaurante(
      await this.cardapio.restauranteDoDono(u.id),
      dia || diaDeBrasilia(new Date()),
    );
  }

  /**
   * Quanto o entregador tem a receber: cada entrega concluída no período, com a taxa, e o total.
   * Ex.: ?de=2026-12-01&ate=2026-12-15. Sem datas, vale o dia de hoje. Só o dono vê.
   */
  @Get('entregadores/:id/extrato')
  async extratoEntregador(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Query('de') de?: string,
    @Query('ate') ate?: string,
  ) {
    const { inicio, fim } = lerPeriodo(de, ate);
    return this.pedidos.extratoDoEntregador(
      await this.cardapio.restauranteDoDono(u.id),
      id,
      inicio,
      fim,
    );
  }

  /**
   * Ex.: { "status": "aceito" }. Para recusar ou cancelar: { "status": "cancelado", "motivo": "Acabou o gás" }.
   * "Saiu para entrega" (em_rota) não passa por aqui: só o entregador marca, em POST /entregador/entregas/:id/saiu.
   * Para confirmar a entrega: { "status": "entregue", "codigoEntrega": "1234" } (o código que o cliente informa).
   */
  @Post('pedidos/:id/status')
  @HttpCode(200)
  async mudarStatus(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    const status = textoObrigatorio(
      corpo,
      'status',
      'o novo status',
    ) as StatusPedido;
    if (status === 'em_rota')
      throw new ForbiddenException(
        'Só o entregador marca que o pedido saiu para entrega, pelo app dele.',
      );
    if (!STATUS_DO_RESTAURANTE.includes(status))
      throw new BadRequestException('Status inválido.');
    // Com o pedido na cozinha, só a cozinha começa o preparo e marca como pronto; o resto é com quem cuida dos pedidos.
    // O garçom, pela tela Mesas, marca que levou o pedido à mesa (servido).
    const restauranteId = await this.cardapio.restauranteDoDono(
      u.id,
      ...(STATUS_DA_COZINHA.includes(status)
        ? (['cozinha'] as const)
        : status === 'servido'
          ? (['pedidos', 'mesas'] as const)
          : (['pedidos'] as const)),
    );
    // Recusar e cancelar pedem o motivo, que fica na lista de cancelados do dono.
    const motivo = status === 'recusado' || status === 'cancelado' ? lerMotivo(corpo) : undefined;
    return this.pedidos.mudarStatusComoRestaurante(
      restauranteId,
      id,
      status,
      u.id,
      {
        entregadorId: textoOpcional(corpo, 'entregadorId'),
        codigoEntrega: textoOpcional(corpo, 'codigoEntrega'),
        motivo,
      },
    );
  }

  /** Recusados, cancelados e excluídos nos últimos dias (padrão 30), com motivo e quem fez. Só o dono vê. */
  @Get('pedidos/cancelados')
  async cancelados(@UsuarioAtual() u: Usuario, @Query('dias') dias?: string) {
    const n = dias ? Number(dias) : 30;
    if (!Number.isInteger(n) || n < 1 || n > 366) throw new BadRequestException('Período inválido.');
    return this.pedidos.canceladosEExcluidos(await this.cardapio.restauranteDoDono(u.id), n);
  }

  /**
   * Apaga de vez o pedido e a comanda dele: { "motivo": "Pedido repetido" } (o app pede confirmação antes).
   * É do dono, ou do profissional que ele liberou em "Excluir pedidos".
   */
  @Delete('pedidos/:id')
  @HttpCode(204)
  async excluir(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const restauranteId = await this.cardapio.restauranteDoDono(u.id, 'excluir');
    await this.pedidos.excluirComoRestaurante(restauranteId, id, lerMotivo(corpo), u.id);
  }

  /** Troca o garçom de um pedido de mesa. Ex.: { "garcomId": "..." } ou { "garcomId": null }. */
  @Post('pedidos/:id/garcom')
  @HttpCode(200)
  async garcomDoPedido(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    return this.pedidos.definirGarcomDoPedido(
      await this.cardapio.restauranteDoDono(u.id, 'pedidos'),
      id,
      lerGarcomId(corpo),
    );
  }

  /**
   * Escolhe o entregador de um delivery antes de despachar: ele recebe o aviso quando o pedido ficar pronto.
   * Ex.: { "entregadorId": "..." } ou { "entregadorId": null }.
   */
  @Post('pedidos/:id/entregador')
  @HttpCode(200)
  async entregadorDoPedido(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    const valor = (corpo as Record<string, unknown> | null | undefined)
      ?.entregadorId;
    if (valor !== null && typeof valor !== 'string')
      throw new BadRequestException(
        'Informe o entregador (entregadorId), ou null para tirar.',
      );
    return this.pedidos.definirEntregadorDoPedido(
      await this.cardapio.restauranteDoDono(u.id, 'pedidos'),
      id,
      valor,
    );
  }

  /** Garçom da mesa, escolhido pelo dono em Minha loja. Ex.: { "garcomId": "..." } ou { "garcomId": null }. */
  @Patch('mesas/:id')
  async garcomDaMesa(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    return this.pedidos.definirGarcomDaMesa(
      await this.cardapio.restauranteDoDono(u.id),
      id,
      lerGarcomId(corpo),
    );
  }

  /** A lista serve às duas telas: Mesas (contas) e Minha loja (cadastro e QR Code). */
  @Get('mesas')
  async mesas(@UsuarioAtual() u: Usuario) {
    return this.pedidos.listarMesas(
      await this.cardapio.restauranteDoDono(u.id, 'mesas', 'loja'),
    );
  }

  /** Criar e remover mesas é cadastro da loja: fica com quem tem acesso a "Minha loja". */
  @Post('mesas')
  async criarMesa(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.pedidos.criarMesa(
      await this.cardapio.restauranteDoDono(u.id, 'loja'),
      textoObrigatorio(corpo, 'numero', 'o número ou nome da mesa'),
    );
  }

  @Delete('mesas/:id')
  @HttpCode(204)
  async removerMesa(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.pedidos.desativarMesa(
      await this.cardapio.restauranteDoDono(u.id, 'loja'),
      id,
    );
  }

  /**
   * O garçom ou o atendente lança o pedido que anotou na mesa.
   * Ex.: { "itens": [{ "itemId": "...", "quantidade": 2 }], "nome": "João", "observacao": "sem cebola" }.
   */
  @Post('mesas/:id/pedidos')
  async lancarNaMesa(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    return this.pedidos.lancarPelaEquipe(
      await this.cardapio.restauranteDoDono(u.id, 'mesas'),
      id,
      {
        itens: lerItens(corpo),
        nome: textoOpcional(corpo, 'nome'),
        observacao: textoOpcional(corpo, 'observacao'),
      },
      u.id,
    );
  }

  /**
   * Venda no balcão, sem mesa. Ex.: { "itens": [{ "itemId": "...", "quantidade": 1 }], "nome": "João" }.
   * Com "entregue": true, o cliente já levou o produto: a venda não passa pela cozinha.
   */
  @Post('balcao/pedidos')
  async lancarNoBalcao(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.pedidos.lancarNoBalcao(
      await this.cardapio.restauranteDoDono(u.id, 'mesas', 'caixa'),
      {
        itens: lerItens(corpo),
        nome: textoOpcional(corpo, 'nome'),
        observacao: textoOpcional(corpo, 'observacao'),
        entregue: booleanoOpcional(corpo, 'entregue') ?? false,
      },
      u.id,
    );
  }

  @Post('mesas/:id/fechar-conta')
  @HttpCode(200)
  async fecharConta(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    // Opcional: { "forma": "debito" } registra como a mesa pagou nas comandas.
    const forma = lerForma(corpo) ?? null;
    return this.pedidos.fecharConta(
      await this.cardapio.restauranteDoDono(u.id, 'mesas', 'caixa'),
      id,
      u.id,
      forma,
      lerCpf(corpo),
    );
  }
}

/** Página aberta pelo QR Code da mesa. Não precisa de login. */
@Controller('mesas')
export class MesaPublicaController {
  constructor(private readonly pedidos: PedidosService) {}

  @Get(':codigo')
  ver(@Param('codigo') codigo: string) {
    return this.pedidos.paginaDaMesa(codigo);
  }

  /** O cliente pede para fechar a comanda. Ex.: { "forma": "pix" } (opcional: dinheiro, debito, credito ou pix). */
  @Post(':codigo/fechar-comanda')
  @HttpCode(200)
  fecharComanda(@Param('codigo') codigo: string, @Body() corpo: unknown) {
    return this.pedidos.pedirFechamento(codigo, lerForma(corpo) ?? null);
  }

  /** Sem login; com o token do cliente (opcional), o pedido aparece em Meus pedidos dele. */
  @Post(':codigo/pedidos')
  async pedir(
    @Param('codigo') codigo: string,
    @Body() corpo: unknown,
    @Headers('authorization') authorization?: string,
  ) {
    return this.pedidos.criarNaMesa(
      codigo,
      {
        itens: lerItens(corpo),
        nome: textoOpcional(corpo, 'nome'),
        observacao: textoOpcional(corpo, 'observacao'),
      },
      await this.pedidos.clienteDoToken(authorization),
    );
  }
}

/** Retorno do gateway de pagamento. */
@Controller('pagamentos')
export class PagamentosController {
  constructor(private readonly pedidos: PedidosService) {}

  /**
   * Só em desenvolvimento: simula o cliente pagando o Pix ou o cartão.
   * Quando o gateway real entrar, a confirmação vem pelo webhook assinado dele.
   */
  @Post('simulado/:id/confirmar')
  @HttpCode(200)
  async confirmarSimulado(@Param('id') id: string) {
    this.pedidos.garantirSimulado();
    const pagamento = await this.pedidos.pagamentoPorId(id);
    return this.pedidos.confirmarPagamento('simulado', pagamento.gatewayId);
  }

  /** Avisos do Mercado Pago. Cadastre esta URL na aplicação do PedeAí no Mercado Pago (evento "Pagamentos"). */
  @Post('mercado-pago/webhook')
  @HttpCode(200)
  webhookMercadoPago(@Body() corpo: unknown) {
    return this.pedidos.webhookMercadoPago(corpo);
  }

  /** Avisos do Asaas, o gateway antigo, sobre os pedidos que foram cobrados por ele. */
  @Post('asaas/webhook')
  @HttpCode(200)
  webhookAsaas(
    @Headers('asaas-access-token') token: string | undefined,
    @Body() corpo: unknown,
  ) {
    return this.pedidos.webhookAsaas(token, corpo);
  }
}

/** Tela do entregador: entra com o celular que o restaurante cadastrou. */
@Controller('entregador')
@UseGuards(AutenticadoGuard)
export class EntregadorController {
  constructor(private readonly pedidos: PedidosService) {}

  @Get('entregas')
  entregas(@UsuarioAtual() u: Usuario) {
    return this.pedidos.entregasDoEntregador(u);
  }

  /**
   * Quanto o entregador tem a receber dos restaurantes: cada entrega concluída no período, com a taxa, e o total.
   * Ex.: ?de=2026-12-01&ate=2026-12-15. Sem datas, vale o dia de hoje.
   */
  @Get('extrato')
  extrato(
    @UsuarioAtual() u: Usuario,
    @Query('de') de?: string,
    @Query('ate') ate?: string,
  ) {
    const { inicio, fim } = lerPeriodo(de, ate);
    return this.pedidos.extratoDoProprioEntregador(u, inicio, fim);
  }

  /** Ex.: { "latitude": -20.33, "longitude": -40.29 }. Enviado a cada 15 segundos com entrega em rota. */
  @Post('localizacao')
  @HttpCode(204)
  async localizacao(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const { latitude, longitude } = (corpo ?? {}) as {
      latitude?: unknown;
      longitude?: unknown;
    };
    if (
      typeof latitude !== 'number' ||
      typeof longitude !== 'number' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      throw new BadRequestException('Localização inválida.');
    }
    await this.pedidos.atualizarLocalizacao(u, latitude, longitude);
  }

  /** O entregador pegou o pedido pronto e saiu para entregar. */
  @Post('entregas/:id/saiu')
  @HttpCode(200)
  saiu(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    return this.pedidos.sairComoEntregador(u, id);
  }

  /**
   * Ex.: { "codigoEntrega": "1234" }. Se o cliente pagou de outro jeito na hora (ex.: pediu em dinheiro
   * e pagou no Pix), o entregador manda a forma usada: { "codigoEntrega": "1234", "formaPagamento": "pix_entrega" }.
   */
  @Post('entregas/:id/entregue')
  @HttpCode(200)
  entregue(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    const forma = textoOpcional(corpo, 'formaPagamento');
    if (forma !== undefined && !pagaNaEntrega(forma as FormaPagamento))
      throw new BadRequestException(
        'Na entrega, a forma de pagamento deve ser Pix, cartão de crédito, cartão de débito ou dinheiro.',
      );
    return this.pedidos.entregarComoEntregador(
      u,
      id,
      textoObrigatorio(corpo, 'codigoEntrega', 'o código de entrega'),
      forma as FormaPagamento | undefined,
    );
  }
}

function lerGarcomId(corpo: unknown): string | null {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.garcomId;
  if (valor === undefined)
    throw new BadRequestException(
      'Informe o garçom (garcomId), ou null para tirar.',
    );
  if (valor === null || valor === '') return null;
  if (typeof valor !== 'string')
    throw new BadRequestException('Garçom inválido.');
  return valor;
}

function lerTipo(corpo: unknown): 'entrega' | 'retirada' {
  const tipo = textoOpcional(corpo, 'tipo') ?? 'entrega';
  if (tipo !== 'entrega' && tipo !== 'retirada')
    throw new BadRequestException('Tipo deve ser entrega ou retirada.');
  return tipo;
}

/** Dia no formato AAAA-MM-DD, ou undefined quando não veio. */
function lerDiaOpcional(dia: string | undefined, campo: string) {
  if (dia === undefined || dia === '') return undefined;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(dia) ||
    Number.isNaN(Date.parse(`${dia}T00:00:00Z`))
  )
    throw new BadRequestException(
      `O campo "${campo}" deve estar no formato AAAA-MM-DD.`,
    );
  return dia;
}

/** Período de/até (AAAA-MM-DD). Sem datas, vale o dia de hoje; no máximo 1 ano. */
function lerPeriodo(de: string | undefined, ate: string | undefined) {
  const hoje = diaDeBrasilia(new Date());
  const inicio = lerDiaOpcional(de, 'de') ?? hoje;
  const fim = lerDiaOpcional(ate, 'ate') ?? hoje;
  if (inicio > fim)
    throw new BadRequestException(
      'A data inicial deve ser antes da data final.',
    );
  if (Date.parse(fim) - Date.parse(inicio) > 366 * 24 * 60 * 60 * 1000)
    throw new BadRequestException('Escolha um período de até 1 ano.');
  return { inicio, fim };
}
