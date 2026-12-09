import { BadRequestException, Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { pontoOpcional, textoAnulavel, textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { AutenticadoGuard, UsuarioAtual } from './auth.guard.js';
import { AuthService, publicarUsuario, type Usuario } from './auth.service.js';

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

  /** Login: { "telefone": "27999990000", "senha": "..." }. */
  @Post('login')
  @HttpCode(200)
  login(@Body() corpo: unknown) {
    return this.auth.login(textoObrigatorio(corpo, 'telefone', 'seu celular'), senhaDoCorpo(corpo, 'senha'));
  }

  /** Cadastre-se: { nome, telefone, senha, codigo } — o código chega por SMS ao pedir POST /auth/codigo. */
  @Post('cadastrar')
  @HttpCode(201)
  cadastrar(@Body() corpo: unknown) {
    return this.auth.cadastrar({
      nome: textoObrigatorio(corpo, 'nome', 'seu nome'),
      telefone: textoObrigatorio(corpo, 'telefone', 'seu celular'),
      senha: senhaDoCorpo(corpo, 'senha'),
      codigo: textoObrigatorio(corpo, 'codigo', 'o código recebido por SMS'),
    });
  }

  /** Esqueci minha senha: { telefone, codigo, senha } — o código chega por SMS ao pedir POST /auth/codigo. */
  @Post('redefinir-senha')
  @HttpCode(200)
  redefinirSenha(@Body() corpo: unknown) {
    return this.auth.redefinirSenha(
      textoObrigatorio(corpo, 'telefone', 'seu celular'),
      textoObrigatorio(corpo, 'codigo', 'o código recebido por SMS'),
      senhaDoCorpo(corpo, 'senha'),
    );
  }

  @Get('eu')
  @UseGuards(AutenticadoGuard)
  async eu(@UsuarioAtual() usuario: Usuario) {
    // Quem entrou para a lista de administradores depois do login vira admin sem precisar sair e entrar.
    return publicarUsuario(await this.auth.ajustarPapel(usuario));
  }

  /** Cadastro do cliente: { nome, endereco, complemento, latitude, longitude }. O celular é o do login. */
  @Patch('eu')
  @UseGuards(AutenticadoGuard)
  async atualizarEu(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const endereco = textoAnulavel(corpo, 'endereco');
    const ponto = pontoOpcional(corpo);
    return publicarUsuario(
      await this.auth.atualizarPerfil(usuario.id, {
        nome: textoOpcional(corpo, 'nome'),
        endereco,
        complemento: textoAnulavel(corpo, 'complemento'),
        // Endereço novo sem ponto no mapa apaga o ponto antigo, que seria de outro lugar.
        ...(ponto || endereco !== undefined
          ? { latitude: ponto?.latitude ?? null, longitude: ponto?.longitude ?? null }
          : {}),
      }),
    );
  }
}

/** A senha não leva trim: espaços contam. */
function senhaDoCorpo(corpo: unknown, campo: string): string {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (typeof valor !== 'string' || !valor) throw new BadRequestException('Informe a senha.');
  return valor;
}
