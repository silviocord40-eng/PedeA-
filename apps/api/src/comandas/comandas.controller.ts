import { BadRequestException, Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { FORMAS_RECEBIMENTO, type FormaRecebimento } from '@pedeai/shared';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { inteiroAnulavel, textoOpcional } from '../comum/validar.js';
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
   * pedido pago pelo app fecha sozinho como "app".
   */
  @Post(':id/fechar')
  @HttpCode(200)
  async fechar(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.comandas.fechar(await this.loja(u), id, u.id, {
      forma: lerForma(corpo),
      recebidoCentavos: inteiroAnulavel(corpo, 'recebidoCentavos', 'O valor recebido', 1),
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
