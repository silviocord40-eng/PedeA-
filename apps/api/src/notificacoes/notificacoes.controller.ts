import { BadRequestException, Body, Controller, Delete, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { LiberadoSoTelefone } from '../auth/acesso.js';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { textoObrigatorio } from '../comum/validar.js';
import { NotificacoesService } from './notificacoes.service.js';

/** O app registra o celular para receber notificações push. */
@Controller('dispositivos')
@UseGuards(AutenticadoGuard)
@LiberadoSoTelefone()
export class NotificacoesController {
  constructor(private readonly notificacoes: NotificacoesService) {}

  /** Ex.: { "token": "ExponentPushToken[...]", "plataforma": "android" }. */
  @Post()
  @HttpCode(204)
  async registrar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const token = textoObrigatorio(corpo, 'token', 'o token do celular');
    if (!/^Expo(nent)?PushToken\[.+\]$/.test(token)) throw new BadRequestException('Token de notificação inválido.');
    const plataforma = textoObrigatorio(corpo, 'plataforma', 'a plataforma');
    if (!['android', 'ios'].includes(plataforma)) throw new BadRequestException('Plataforma deve ser android ou ios.');
    await this.notificacoes.registrar(u.id, token, plataforma);
  }

  @Delete(':token')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('token') token: string) {
    await this.notificacoes.remover(u.id, token);
  }
}
