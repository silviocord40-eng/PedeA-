import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { LiberadoSoTelefone } from '../auth/acesso.js';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { FidelidadeService } from './fidelidade.service.js';

/**
 * Painel: produtos no programa de fidelidade e quantos brindes saíram. Configura-se em PATCH /restaurantes/meu/itens/:id.
 * Só o dono: o programa de fidelidade não faz parte do acesso dos profissionais.
 */
@Controller('restaurantes/meu/fidelidade')
@UseGuards(AutenticadoGuard)
export class MinhaFidelidadeController {
  constructor(
    private readonly fidelidade: FidelidadeService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get()
  async resumo(@UsuarioAtual() u: Usuario) {
    return this.fidelidade.resumo(await this.cardapio.restauranteDoDono(u.id));
  }
}

/** Cliente: quanto falta para o próximo brinde em cada produto da loja. */
@Controller('lojas')
@UseGuards(AutenticadoGuard)
@LiberadoSoTelefone()
export class FidelidadeClienteController {
  constructor(
    private readonly fidelidade: FidelidadeService,
    private readonly cardapio: CardapioService,
  ) {}

  @Get(':id/fidelidade')
  async doCliente(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    const loja = await this.cardapio.lojaVisivel(id);
    return this.fidelidade.doCliente(loja.id, u.id);
  }
}

/** Cliente: "Minha fidelidade", os programas de todas as lojas em que ele participa. */
@Controller('fidelidade')
@UseGuards(AutenticadoGuard)
@LiberadoSoTelefone()
export class MinhaFidelidadeClienteController {
  constructor(private readonly fidelidade: FidelidadeService) {}

  @Get()
  listar(@UsuarioAtual() u: Usuario) {
    return this.fidelidade.todosDoCliente(u.id);
  }
}
