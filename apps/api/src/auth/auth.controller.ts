import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  pontoOpcional,
  textoAnulavel,
  textoObrigatorio,
  textoOpcional,
} from '../comum/validar.js';
import { AutenticadoGuard, UsuarioAtual } from './auth.guard.js';
import { LimiteDeTentativas } from './limite-tentativas.js';
import {
  type Acesso,
  AcessoAtual,
  dadosEscondidos,
  LiberadoSoTelefone,
} from './acesso.js';
import {
  AuthService,
  publicarMascarado,
  publicarUsuario,
  type Usuario,
} from './auth.service.js';

@Controller('auth')
@UseInterceptors(LimiteDeTentativas)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Passo 1: o app manda o celular e recebe um código por SMS. Com { "finalidade": "cadastro" }, celular já cadastrado é recusado (409). */
  @Post('codigo')
  @HttpCode(202)
  solicitarCodigo(@Body() corpo: unknown) {
    return this.auth.solicitarCodigo(
      textoObrigatorio(corpo, 'telefone', 'seu celular'),
      textoOpcional(corpo, 'finalidade') === 'cadastro',
    );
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

  /**
   * Pedir pelo link só com o celular: { "telefone": "27999990000", "nome": "Maria da Silva" (só no primeiro acesso) }.
   * Com "novo": true (cliente novo, depois do "Não é você?"), celular que já tem cadastro é recusado (409).
   */
  @Post('telefone')
  @HttpCode(200)
  entrarSoTelefone(@Body() corpo: unknown) {
    return this.auth.entrarSoTelefone(
      textoObrigatorio(corpo, 'telefone', 'seu celular'),
      textoOpcional(corpo, 'nome'),
      (corpo as Record<string, unknown> | null | undefined)?.novo === true,
    );
  }

  /** Login: { "telefone": "27999990000", "senha": "..." }. */
  @Post('login')
  @HttpCode(200)
  login(@Body() corpo: unknown) {
    return this.auth.login(
      textoObrigatorio(corpo, 'telefone', 'seu celular'),
      senhaDoCorpo(corpo, 'senha'),
    );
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
  @LiberadoSoTelefone()
  async eu(@UsuarioAtual() usuario: Usuario, @AcessoAtual() acesso: Acesso) {
    if (dadosEscondidos(acesso, usuario)) return publicarMascarado(usuario);
    // Quem entrou para a lista de administradores depois do login vira admin sem precisar sair e entrar.
    return publicarUsuario(await this.auth.ajustarPapel(usuario));
  }

  /** Trocar senha, já logado: { senhaAtual, novaSenha }. Conta ainda sem senha cria a primeira sem a atual. */
  @Post('trocar-senha')
  @HttpCode(200)
  @UseGuards(AutenticadoGuard)
  trocarSenha(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const atual = (corpo as Record<string, unknown> | null | undefined)
      ?.senhaAtual;
    return this.auth.trocarSenha(
      usuario,
      typeof atual === 'string' && atual ? atual : undefined,
      senhaDoCorpo(corpo, 'novaSenha'),
    );
  }

  /** O cliente apaga a própria conta, com os dados pessoais dele: { senha }, se a conta tiver senha. */
  @Delete('eu')
  @HttpCode(204)
  @UseGuards(AutenticadoGuard)
  async excluirConta(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const senha = (corpo as Record<string, unknown> | null | undefined)?.senha;
    await this.auth.excluirConta(usuario, typeof senha === 'string' && senha ? senha : undefined);
  }

  /** Cadastro do cliente: { nome, endereco, complemento, latitude, longitude }. O celular é o do login. */
  @Patch('eu')
  @UseGuards(AutenticadoGuard)
  @LiberadoSoTelefone()
  async atualizarEu(
    @UsuarioAtual() usuario: Usuario,
    @AcessoAtual() acesso: Acesso,
    @Body() corpo: unknown,
  ) {
    const endereco = textoAnulavel(corpo, 'endereco');
    const ponto = pontoOpcional(corpo);
    let dados = {
      nome: textoOpcional(corpo, 'nome'),
      endereco,
      complemento: textoAnulavel(corpo, 'complemento'),
      // Endereço novo sem ponto no mapa apaga o ponto antigo, que seria de outro lugar.
      ...(ponto || endereco !== undefined
        ? {
            latitude: ponto?.latitude ?? null,
            longitude: ponto?.longitude ?? null,
          }
        : {}),
    };
    if (dadosEscondidos(acesso, usuario)) {
      // Só com o celular, dá para completar o cadastro (primeiro acesso), mas não trocar o que já estava salvo.
      const temEndereco = !!usuario.endereco;
      dados = {
        nome: undefined,
        endereco: temEndereco ? undefined : dados.endereco,
        complemento:
          temEndereco || usuario.complemento ? undefined : dados.complemento,
        ...(temEndereco
          ? {}
          : { latitude: dados.latitude, longitude: dados.longitude }),
      };
      const atualizado = await this.auth.atualizarPerfil(usuario.id, dados);
      return temEndereco
        ? publicarMascarado(atualizado)
        : publicarUsuario(atualizado);
    }
    return publicarUsuario(await this.auth.atualizarPerfil(usuario.id, dados));
  }
}

/** A senha não leva trim: espaços contam. */
function senhaDoCorpo(corpo: unknown, campo: string): string {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (typeof valor !== 'string' || !valor)
    throw new BadRequestException('Informe a senha.');
  return valor;
}
