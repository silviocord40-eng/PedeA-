import {
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import { and, desc, eq, gt, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import {
  codigosLogin,
  comandas,
  dispositivos,
  enderecos,
  entregadores,
  funcionarios,
  gestores,
  itensPedido,
  notasFiscais,
  pedidos,
  usuarios,
} from '../db/schema.js';
import { mascararEndereco, primeiroNome } from './acesso.js';
import { EnviadorSms } from './enviador-sms.js';
import { emitirToken } from './tokens.js';

export const VALIDADE_CODIGO_MS = 10 * 60 * 1000;
export const INTERVALO_REENVIO_MS = 60 * 1000;
export const MAX_TENTATIVAS = 5;
export const MAX_ERROS_SENHA = 5;
export const TRAVA_SENHA_MS = 15 * 60 * 1000;
export const SENHA_MINIMA = 6;

const scryptAsync = promisify(scrypt) as (
  senha: string,
  sal: Buffer,
  tamanho: number,
) => Promise<Buffer>;

export async function gerarHashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  const hash = await scryptAsync(senha, sal, 64);
  return `${sal.toString('hex')}:${hash.toString('hex')}`;
}

async function senhaConfere(senha: string, guardado: string): Promise<boolean> {
  const [sal, hash] = guardado.split(':');
  if (!sal || !hash) return false;
  const calculado = await scryptAsync(senha, Buffer.from(sal, 'hex'), 64);
  return timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}

export function senhaValida(senha: string): string {
  if (senha.length < SENHA_MINIMA)
    throw new BadRequestException(
      `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`,
    );
  if (senha.length > 128)
    throw new BadRequestException('A senha é longa demais.');
  return senha;
}

/** Usuário sem os campos de senha, para devolver ao app. */
export function publicarUsuario(u: Usuario) {
  const {
    senhaHash: _hash,
    tentativasSenha: _tentativas,
    senhaTravadaAte: _trava,
    cpf: _cpf,
    gatewayClienteId: _gateway,
    excluidoEm: _excluido,
    ...resto
  } = u;
  return { ...resto, temSenha: !!u.senhaHash, temCpf: !!u.cpf };
}

export type Usuario = typeof usuarios.$inferSelect;

export const CELULAR_DE_OUTRO_CLIENTE =
  'Este celular já está cadastrado em nome de outro cliente. Informe o seu próprio celular.';

export const CELULAR_JA_CADASTRADO =
  'Este celular já está cadastrado. Entre com sua senha ou use "Esqueci minha senha".';

/** O que a sessão só com o celular vê do cadastro: primeiro nome e endereço sem número exato nem CEP. */
export function publicarMascarado(u: Usuario) {
  return {
    ...publicarUsuario(u),
    nome: primeiroNome(u.nome),
    endereco: u.endereco ? mascararEndereco(u.endereco) : null,
    complemento: u.complemento ? '•••' : null,
    latitude: null,
    longitude: null,
    email: null,
    /** O app mostra os dados como estão e manda "usarEnderecoSalvo" no pedido. */
    mascarado: true,
  };
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly sms: EnviadorSms,
  ) {}

  async atualizarPerfil(
    id: string,
    dados: {
      nome?: string;
      endereco?: string | null;
      complemento?: string | null;
      latitude?: number | null;
      longitude?: number | null;
    },
  ): Promise<Usuario> {
    if (dados.nome !== undefined && dados.nome.length < 3)
      throw new BadRequestException('Informe seu nome completo.');
    const mudancas = Object.fromEntries(
      Object.entries(dados).filter(([, v]) => v !== undefined),
    );
    if (Object.keys(mudancas).length === 0) {
      return (
        await this.db.select().from(usuarios).where(eq(usuarios.id, id))
      )[0]!;
    }
    const [u] = await this.db
      .update(usuarios)
      .set(mudancas)
      .where(eq(usuarios.id, id))
      .returning();
    return u!;
  }

  private telefoneValido(entrada: string): string {
    const telefone = normalizarTelefone(entrada);
    if (!telefone)
      throw new BadRequestException('Informe um celular válido com DDD.');
    return telefone;
  }

  private hash(telefone: string, codigo: string): string {
    return createHmac('sha256', this.config.jwtSecret)
      .update(`${telefone}:${codigo}`)
      .digest('hex');
  }

  /**
   * Gera um código de 6 dígitos e envia por SMS. Com `paraCadastro`, recusa antes de enviar o SMS
   * se o celular já tiver cadastro (cada celular é de um cliente só).
   */
  async solicitarCodigo(
    entrada: string,
    paraCadastro = false,
  ): Promise<{
    telefone: string;
    expiraEmSegundos: number;
    codigoDemo?: string;
  }> {
    const telefone = this.telefoneValido(entrada);
    if (paraCadastro && (await this.buscarPorTelefone(telefone)))
      throw new ConflictException(CELULAR_JA_CADASTRADO);
    const agora = Date.now();

    const [recente] = await this.db
      .select({ id: codigosLogin.id })
      .from(codigosLogin)
      .where(
        and(
          eq(codigosLogin.telefone, telefone),
          gt(codigosLogin.criadoEm, new Date(agora - INTERVALO_REENVIO_MS)),
        ),
      )
      .limit(1);
    if (recente) {
      throw new HttpException(
        'Aguarde um minuto para pedir outro código.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const codigo = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.db.insert(codigosLogin).values({
      telefone,
      codigoHash: this.hash(telefone, codigo),
      expiraEm: new Date(agora + VALIDADE_CODIGO_MS),
    });
    await this.sms.enviar(
      telefone,
      `Seu código do PedeAí é ${codigo}. Ele vale por 10 minutos.`,
    );
    return {
      telefone,
      expiraEmSegundos: VALIDADE_CODIGO_MS / 1000,
      ...(this.config.modoDemo ? { codigoDemo: codigo } : {}),
    };
  }

  /** Confere o código recebido por SMS e o marca como usado. */
  /** Confere o código e o marca como usado. `consumir: false` só confere (o código continua valendo). */
  private async conferirCodigo(
    telefone: string,
    codigo: string,
    consumir = true,
  ) {
    const [registro] = await this.db
      .select()
      .from(codigosLogin)
      .where(
        and(
          eq(codigosLogin.telefone, telefone),
          isNull(codigosLogin.usadoEm),
          gt(codigosLogin.expiraEm, new Date()),
        ),
      )
      .orderBy(desc(codigosLogin.criadoEm))
      .limit(1);

    if (!registro)
      throw new UnauthorizedException(
        'Código vencido ou inexistente. Peça um novo código.',
      );
    if (registro.tentativas >= MAX_TENTATIVAS) {
      throw new HttpException(
        'Muitas tentativas. Peça um novo código.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const esperado = Buffer.from(registro.codigoHash, 'hex');
    const informado = Buffer.from(this.hash(telefone, codigo.trim()), 'hex');
    if (!timingSafeEqual(esperado, informado)) {
      await this.db
        .update(codigosLogin)
        .set({ tentativas: registro.tentativas + 1 })
        .where(eq(codigosLogin.id, registro.id));
      throw new UnauthorizedException('Código incorreto.');
    }
    if (consumir) {
      await this.db
        .update(codigosLogin)
        .set({ usadoEm: new Date() })
        .where(eq(codigosLogin.id, registro.id));
    }
  }

  private async buscarPorTelefone(
    telefone: string,
  ): Promise<Usuario | undefined> {
    const [usuario] = await this.db
      .select()
      .from(usuarios)
      .where(eq(usuarios.telefone, telefone))
      .limit(1);
    return usuario;
  }

  /** Quem está na lista de administradores vira admin ao entrar. */
  async ajustarPapel(usuario: Usuario): Promise<Usuario> {
    if (
      this.config.adminTelefones.includes(usuario.telefone) &&
      usuario.papel !== 'admin'
    ) {
      [usuario] = await this.db
        .update(usuarios)
        .set({ papel: 'admin' })
        .where(eq(usuarios.id, usuario.id))
        .returning();
    }
    return usuario;
  }

  private async sessao(usuario: Usuario) {
    return {
      token: await emitirToken(usuario.id, this.config.jwtSecret),
      usuario: publicarUsuario(usuario),
    };
  }

  /**
   * Pedir pelo link só com o celular, sem código. Quem é novo informa o nome e o cadastro é criado na hora.
   * Quem volta recebe uma sessão limitada (ver acesso.ts), com o endereço salvo mascarado.
   * Contas protegidas (com senha, da equipe, entregador ou admin) continuam exigindo o código ou a senha.
   */
  async entrarSoTelefone(entrada: string, nome?: string, clienteNovo = false) {
    const telefone = this.telefoneValido(entrada);
    // "Não é você?": o formulário de cliente novo não entra na conta de quem já tem este celular.
    if (clienteNovo && (await this.buscarPorTelefone(telefone)))
      throw new ConflictException(CELULAR_DE_OUTRO_CLIENTE);
    const protegida = new ConflictException(
      'Este celular tem uma conta protegida. Entre com o código por SMS ou com a senha.',
    );
    if (this.config.adminTelefones.includes(telefone)) throw protegida;
    const [equipe] = await this.db
      .select({ id: funcionarios.id })
      .from(funcionarios)
      .where(
        and(eq(funcionarios.telefone, telefone), eq(funcionarios.ativo, true)),
      )
      .limit(1);
    const [entrega] = await this.db
      .select({ id: entregadores.id })
      .from(entregadores)
      .where(
        and(eq(entregadores.telefone, telefone), eq(entregadores.ativo, true)),
      )
      .limit(1);
    if (equipe || entrega) throw protegida;
    let usuario = await this.buscarPorTelefone(telefone);
    if (usuario && (usuario.papel !== 'cliente' || usuario.senhaHash))
      throw protegida;
    const novo = !usuario;
    if (!usuario) {
      if (!nome || nome.trim().length < 3)
        throw new BadRequestException('Primeiro acesso: informe seu nome.');
      [usuario] = await this.db
        .insert(usuarios)
        .values({ nome: nome.trim(), telefone, papel: 'cliente' })
        .returning();
    }
    const token = await emitirToken(
      usuario!.id,
      this.config.jwtSecret,
      novo ? 'telefone-novo' : 'telefone',
    );
    // Quem acabou de se cadastrar vê os próprios dados; quem volta, mascarados.
    return {
      token,
      usuario: novo ? publicarUsuario(usuario!) : publicarMascarado(usuario!),
    };
  }

  /** Entrar só com o código por SMS (contas antigas). Cria o usuário no primeiro acesso. */
  async entrar(entrada: string, codigo: string, nome?: string) {
    const telefone = this.telefoneValido(entrada);
    let usuario = await this.buscarPorTelefone(telefone);
    // Primeiro acesso sem nome: confere o código, mas não o gasta, para o app pedir o nome e mandar de novo.
    await this.conferirCodigo(telefone, codigo, !!usuario || !!nome);
    if (!usuario) {
      if (!nome)
        throw new BadRequestException('Primeiro acesso: informe seu nome.');
      [usuario] = await this.db
        .insert(usuarios)
        .values({
          nome,
          telefone,
          papel: this.config.adminTelefones.includes(telefone)
            ? 'admin'
            : 'cliente',
        })
        .returning();
    }
    return this.sessao(await this.ajustarPapel(usuario!));
  }

  /**
   * Cadastre-se: nome, celular e senha. O celular é confirmado pelo código enviado por SMS.
   * Celular que já tem cadastro (com ou sem senha) não cadastra de novo: o dono entra na conta dele
   * ou cria a senha em "Esqueci minha senha", sem trocar o nome de quem já é cliente.
   */
  async cadastrar(dados: {
    nome: string;
    telefone: string;
    senha: string;
    codigo: string;
  }) {
    const telefone = this.telefoneValido(dados.telefone);
    const senha = senhaValida(dados.senha);
    if (await this.buscarPorTelefone(telefone))
      throw new ConflictException(CELULAR_JA_CADASTRADO);
    await this.conferirCodigo(telefone, dados.codigo);
    const senhaHash = await gerarHashSenha(senha);
    const [usuario] = await this.db
      .insert(usuarios)
      .values({
        nome: dados.nome,
        telefone,
        senhaHash,
        papel: this.config.adminTelefones.includes(telefone)
          ? 'admin'
          : 'cliente',
      })
      .onConflictDoNothing({ target: usuarios.telefone })
      .returning();
    // Dois cadastros ao mesmo tempo com o mesmo celular: só o primeiro entra.
    if (!usuario) throw new ConflictException(CELULAR_JA_CADASTRADO);
    return this.sessao(await this.ajustarPapel(usuario));
  }

  /** Login com celular e senha. Depois de 5 erros seguidos, trava por 15 minutos. */
  async login(entrada: string, senha: string) {
    const telefone = normalizarTelefone(entrada);
    const usuario = telefone
      ? await this.buscarPorTelefone(telefone)
      : undefined;
    const erro = new UnauthorizedException('Celular ou senha incorretos.');
    if (!usuario) throw erro;
    if (!usuario.senhaHash) {
      throw new UnauthorizedException(
        'Sua conta ainda não tem senha. Toque em "Esqueci minha senha" para criar uma.',
      );
    }
    await this.conferirSenha(
      usuario as Usuario & { senhaHash: string },
      senha,
      erro,
    );
    const [ok] = await this.db
      .update(usuarios)
      .set({ tentativasSenha: 0, senhaTravadaAte: null })
      .where(eq(usuarios.id, usuario.id))
      .returning();
    return this.sessao(await this.ajustarPapel(ok!));
  }

  /** Esqueci minha senha: confirma o código por SMS e grava a nova senha (também cria a senha de contas antigas). */
  async redefinirSenha(entrada: string, codigo: string, novaSenha: string) {
    const telefone = this.telefoneValido(entrada);
    const senha = senhaValida(novaSenha);
    const usuario = await this.buscarPorTelefone(telefone);
    if (!usuario)
      throw new NotFoundException(
        'Não achamos cadastro com este celular. Toque em "Cadastre-se".',
      );
    await this.conferirCodigo(telefone, codigo);
    const [atualizado] = await this.db
      .update(usuarios)
      .set({
        senhaHash: await gerarHashSenha(senha),
        tentativasSenha: 0,
        senhaTravadaAte: null,
      })
      .where(eq(usuarios.id, usuario.id))
      .returning();
    return this.sessao(await this.ajustarPapel(atualizado!));
  }

  /**
   * Confere a senha. Depois de 5 erros seguidos, trava por 15 minutos (vale para o login e para trocar a senha).
   * Senha certa zera os erros.
   */
  private async conferirSenha(
    usuario: Usuario & { senhaHash: string },
    senha: string,
    erro: HttpException,
  ) {
    if (usuario.senhaTravadaAte && usuario.senhaTravadaAte > new Date()) {
      throw new HttpException(
        'Muitas tentativas erradas. Espere 15 minutos ou use "Esqueci minha senha".',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!(await senhaConfere(senha, usuario.senhaHash))) {
      const tentativas = usuario.tentativasSenha + 1;
      await this.db
        .update(usuarios)
        .set(
          tentativas >= MAX_ERROS_SENHA
            ? {
                tentativasSenha: 0,
                senhaTravadaAte: new Date(Date.now() + TRAVA_SENHA_MS),
              }
            : { tentativasSenha: tentativas },
        )
        .where(eq(usuarios.id, usuario.id));
      throw erro;
    }
  }

  /**
   * Trocar senha, já logado: confere a senha atual e grava a nova.
   * Conta antiga, ainda sem senha, cria a primeira sem informar a atual (a sessão já foi aberta com o código por SMS).
   */
  async trocarSenha(
    usuario: Usuario,
    senhaAtual: string | undefined,
    novaSenha: string,
  ) {
    const senha = senhaValida(novaSenha);
    if (usuario.senhaHash) {
      if (!senhaAtual) throw new BadRequestException('Informe a senha atual.');
      await this.conferirSenha(
        usuario as Usuario & { senhaHash: string },
        senhaAtual,
        new UnauthorizedException('A senha atual está errada.'),
      );
    }
    const [atualizado] = await this.db
      .update(usuarios)
      .set({
        senhaHash: await gerarHashSenha(senha),
        tentativasSenha: 0,
        senhaTravadaAte: null,
      })
      .where(eq(usuarios.id, usuario.id))
      .returning();
    return publicarUsuario(atualizado!);
  }

  /**
   * O cliente apaga a própria conta: saem o nome, o celular, o CPF, os endereços e a senha, do cadastro e dos
   * pedidos. Os pedidos continuam nos números do restaurante, sem dizer de quem foram. Não dá para desfazer; o
   * mesmo celular pode se cadastrar de novo, do zero.
   */
  async excluirConta(usuario: Usuario, senha: string | undefined) {
    if (usuario.papel !== 'cliente')
      throw new ForbiddenException(
        'Esta conta é usada no trabalho (restaurante, equipe ou entregas). Para apagá-la, fale com o PedeAí.',
      );
    if (usuario.senhaHash) {
      if (!senha) throw new BadRequestException('Informe sua senha para excluir a conta.');
      await this.conferirSenha(
        usuario as Usuario & { senhaHash: string },
        senha,
        new UnauthorizedException('A senha está errada.'),
      );
    }
    await this.db.transaction(async (tx) => {
      const [emAndamento] = await tx
        .select({ id: pedidos.id })
        .from(pedidos)
        .where(
          and(
            eq(pedidos.clienteId, usuario.id),
            notInArray(pedidos.status, ['recusado', 'entregue', 'servido', 'cancelado']),
          ),
        )
        .limit(1);
      if (emAndamento)
        throw new ConflictException('Você tem um pedido em andamento. Espere ele terminar para excluir a conta.');
      const dele = tx.select({ id: pedidos.id }).from(pedidos).where(eq(pedidos.clienteId, usuario.id));
      await tx.update(itensPedido).set({ observacao: null }).where(inArray(itensPedido.pedidoId, dele));
      const notas = tx
        .select({ id: comandas.notaFiscalId })
        .from(comandas)
        .where(and(inArray(comandas.pedidoId, dele), isNotNull(comandas.notaFiscalId)));
      await tx.update(notasFiscais).set({ dados: {} }).where(inArray(notasFiscais.id, notas));
      await tx
        .update(pedidos)
        .set({
          clienteId: null,
          nomeCliente: null,
          cpfNota: null,
          telefoneCliente: null,
          enderecoId: null,
          enderecoEntrega: null,
          complementoEntrega: null,
          latitudeEntrega: null,
          longitudeEntrega: null,
          observacao: null,
          avaliacaoObservacao: null,
        })
        .where(eq(pedidos.clienteId, usuario.id));
      await tx.delete(enderecos).where(eq(enderecos.usuarioId, usuario.id));
      await tx.delete(gestores).where(eq(gestores.usuarioId, usuario.id));
      await tx.delete(dispositivos).where(eq(dispositivos.usuarioId, usuario.id));
      await tx.delete(codigosLogin).where(eq(codigosLogin.telefone, usuario.telefone));
      await tx
        .update(usuarios)
        .set({
          nome: 'Conta excluída',
          telefone: `excluido:${usuario.id}`,
          email: null,
          senhaHash: null,
          endereco: null,
          complemento: null,
          latitude: null,
          longitude: null,
          cpf: null,
          gatewayClienteId: null,
          excluidoEm: new Date(),
        })
        .where(eq(usuarios.id, usuario.id));
    });
  }
}
