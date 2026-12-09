import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { AutenticadoGuard, UsuarioAtual } from './auth.guard.js';
import { AuthService, type Usuario } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Passo 1: o app manda o celular e recebe um código por SMS. */
  @Post('codigo')
  @HttpCode(202)
  solicitarCodigo(@Body() corpo: unknown) {
    return this.auth.solicitarCodigo(textoObrigatorio(corpo, 'telefone', 'seu celular'));
  }

  /** Passo 2: o app manda o código e recebe o token de acesso. */
  @Post('entrar')
  @HttpCode(200)
  entrar(@Body() corpo: unknown) {
    return this.auth.entrar(
      textoObrigatorio(corpo, 'telefone', 'seu celular'),
      textoObrigatorio(corpo, 'codigo', 'o código recebido por SMS'),
      textoOpcional(corpo, 'nome'),
    );
  }

  @Get('eu')
  @UseGuards(AutenticadoGuard)
  eu(@UsuarioAtual() usuario: Usuario) {
    return usuario;
  }
}
