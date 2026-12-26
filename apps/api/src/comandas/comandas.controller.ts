import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { FORMAS_CONFERIDAS, FORMAS_RECEBIMENTO, type FormaRecebimento } from '@pedeai/shared';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { inteiroAnulavel, inteiroOpcional, lerCpf, textoOpcional } from '../comum/validar.js';
import { CaixaService } from './caixa.service.js';
import { ComandasService } from './comandas.service.js';

/** Caixa: comandas de cada pedido para receber e fechar. Quem tem o acesso "Caixa" usa. */
@Controller('restaurantes/meu/comandas')
@UseGuards(AutenticadoGuard)
export class ComandasController {
  constructor(
    private readonly comandas: ComandasService,
    private readonly cardapio: CardapioService,
  ) {}

  private loja(u: Usuario) {
    return this.cardapio.restauranteDoDono(u.id, 'caixa');
  }

  /** Comandas do dia (?dia=AAAA-MM-DD, padrão hoje), as abertas de dias anteriores e o resumo do caixa. */
  @Get()
  async listar(@UsuarioAtual() u: Usuario, @Query('dia') dia?: string) {
    return this.comandas.listar(await this.loja(u), { dia: dia || undefined });
  }

  /**
   * Ex.: { "forma": "dinheiro", "recebidoCentavos": 5000 } (o troco é calculado).
   * forma: dinheiro, debito, credito ou pix. Sem forma, vale a que o cliente escolheu ao pedir;
   * pedido pago pelo app fecha sozinho como "app". Na loja "Com fiscal", `cpf` (opcional) vai na nota.
   */
  @Post(':id/fechar')
  @HttpCode(200)
  async fechar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.comandas.fechar(await this.loja(u), id, u.id, {
      forma: lerForma(corpo),
      recebidoCentavos: inteiroAnulavel(corpo, 'recebidoCentavos', 'O valor recebido', 1),
      cpf: lerCpf(corpo),
    });
  }

  /** Desfaz o fechamento (ex.: escolheu a forma errada). */
  @Post(':id/reabrir')
  @HttpCode(200)
  async reabrir(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    return this.comandas.reabrir(await this.loja(u), id);
  }
}

export function lerForma(corpo: unknown): FormaRecebimento | undefined {
  const forma = textoOpcional(corpo, 'forma');
  if (forma === undefined) return undefined;
  if (!(FORMAS_RECEBIMENTO as readonly string[]).includes(forma)) {
    throw new BadRequestException(`Forma deve ser uma destas: ${FORMAS_RECEBIMENTO.join(', ')}.`);
  }
  return forma as FormaRecebimento;
}

/** Abertura e fechamento do caixa (turno), com o histórico dos fechamentos. */
@Controller('restaurantes/meu/caixa')
@UseGuards(AutenticadoGuard)
export class CaixaController {
  constructor(
    private readonly caixa: CaixaService,
    private readonly cardapio: CardapioService,
  ) {}

  private loja(u: Usuario) {
    return this.cardapio.restauranteDoDono(u.id, 'caixa');
  }

  /** Caixa aberto (com o esperado até agora) e os últimos 30 fechamentos. */
  @Get()
  async situacao(@UsuarioAtual() u: Usuario) {
    return this.caixa.situacao(await this.loja(u));
  }

  /** Ex.: { "valorInicialCentavos": 10000 } (fundo de troco; padrão 0). */
  @Post('abrir')
  async abrir(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.caixa.abrir(await this.loja(u), u.id, inteiroOpcional(corpo, 'valorInicialCentavos', 'O fundo de troco') ?? 0);
  }

  /**
   * Ex.: { "contado": { "dinheiro": 25300, "debito": 18000, "credito": 9000, "pix": 4500 }, "observacao": "..." }.
   * Dinheiro é obrigatório; as outras formas, opcionais.
   */
  @Post('fechar')
  @HttpCode(200)
  async fechar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const bruto = (corpo as Record<string, unknown> | null | undefined)?.contado;
    if (!bruto || typeof bruto !== 'object') throw new BadRequestException('Informe o valor contado (contado.dinheiro).');
    const contado = Object.fromEntries(
      FORMAS_CONFERIDAS.map((f) => [f, inteiroOpcional(bruto, f, `O valor contado em ${f}`) ?? null]),
    );
    const observacao = textoOpcional(corpo, 'observacao')?.slice(0, 500) ?? null;
    return this.caixa.fechar(await this.loja(u), u.id, contado, observacao);
  }
}
