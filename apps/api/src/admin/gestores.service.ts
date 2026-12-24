import { ConflictException, BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { normalizarTelefone } from '@pedeai/shared';
import { asc, eq } from 'drizzle-orm';
import { gerarHashSenha, senhaValida, type Usuario } from '../auth/auth.service.js';
import { idValido } from '../comum/validar.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { gestores, usuarios } from '../db/schema.js';

type Gestor = typeof gestores.$inferSelect;

/**
 * Gestores da administração: entram com celular e senha e só consultam o painel. O acesso é o papel "gestor" da conta,
 * conferido a cada chamada: desabilitar ou remover vale na hora, mesmo com o painel aberto.
 */
@Injectable()
export class GestoresService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async listar() {
    const lista = await this.db
      .select({ gestor: gestores, usuario: usuarios })
      .from(gestores)
      .innerJoin(usuarios, eq(usuarios.id, gestores.usuarioId))
      .orderBy(asc(usuarios.nome));
    return lista.map(({ gestor, usuario }) => publicar(gestor, usuario));
  }

  async criar(dados: { nome: string; telefone: string; senha: string }) {
    const telefone = this.telefoneValido(dados.telefone);
    const nome = nomeValido(dados.nome);
    const senhaHash = await gerarHashSenha(senhaValida(dados.senha));
    const conta = await this.contaLivre(telefone);
    const acesso = { nome, papel: 'gestor' as const, senhaHash, tentativasSenha: 0, senhaTravadaAte: null };
    return this.db.transaction(async (tx) => {
      const [usuario] = conta
        ? await tx.update(usuarios).set(acesso).where(eq(usuarios.id, conta.id)).returning()
        : await tx
            .insert(usuarios)
            .values({ telefone, ...acesso })
            .returning();
      const [gestor] = await tx.insert(gestores).values({ usuarioId: usuario!.id }).returning();
      return publicar(gestor!, usuario!);
    });
  }

  async editar(id: string, dados: { nome?: string; telefone?: string; senha?: string; habilitado?: boolean }) {
    const { gestor, usuario } = await this.buscar(id);
    if (outroAcesso(usuario))
      throw new ConflictException('Esta conta agora tem outro acesso no PedeAí. Aqui dá só para remover o gestor.');
    const telefone = dados.telefone ? this.telefoneValido(dados.telefone) : usuario.telefone;
    if (telefone !== usuario.telefone && (await this.porTelefone(telefone)))
      throw new ConflictException('Este celular já tem outra conta no PedeAí.');
    const habilitado = dados.habilitado ?? gestor.habilitado;
    const senhaHash = dados.senha ? await gerarHashSenha(senhaValida(dados.senha)) : undefined;
    return this.db.transaction(async (tx) => {
      const [u] = await tx
        .update(usuarios)
        .set({
          telefone,
          ...(dados.nome ? { nome: nomeValido(dados.nome) } : {}),
          papel: habilitado ? 'gestor' : 'cliente',
          ...(senhaHash ? { senhaHash, tentativasSenha: 0, senhaTravadaAte: null } : {}),
        })
        .where(eq(usuarios.id, usuario.id))
        .returning();
      const [g] = await tx.update(gestores).set({ habilitado }).where(eq(gestores.id, id)).returning();
      return publicar(g!, u!);
    });
  }

  /** Tira o acesso e a senha. A conta vira de cliente, para a pessoa continuar pedindo comida com o mesmo celular. */
  async remover(id: string) {
    const { usuario } = await this.buscar(id);
    await this.db.transaction(async (tx) => {
      // Se a conta ganhou outro papel depois de desabilitada (da equipe de um restaurante, por exemplo), ele fica.
      if (!outroAcesso(usuario))
        await tx.update(usuarios).set({ papel: 'cliente', senhaHash: null }).where(eq(usuarios.id, usuario.id));
      await tx.delete(gestores).where(eq(gestores.id, id));
    });
  }

  private async buscar(id: string) {
    if (!idValido(id)) throw new NotFoundException('Gestor não encontrado.');
    const [linha] = await this.db
      .select({ gestor: gestores, usuario: usuarios })
      .from(gestores)
      .innerJoin(usuarios, eq(usuarios.id, gestores.usuarioId))
      .where(eq(gestores.id, id));
    if (!linha) throw new NotFoundException('Gestor não encontrado.');
    return linha;
  }

  private telefoneValido(entrada: string): string {
    const telefone = normalizarTelefone(entrada);
    if (!telefone) throw new BadRequestException('Informe um celular válido com DDD.');
    if (this.config.adminTelefones.includes(telefone))
      throw new ConflictException('Este celular já é de um administrador.');
    return telefone;
  }

  private async porTelefone(telefone: string): Promise<Usuario | undefined> {
    return (await this.db.select().from(usuarios).where(eq(usuarios.telefone, telefone)).limit(1))[0];
  }

  /** Conta de cliente pode virar gestor; de restaurante, da equipe de um ou de entregador, não. */
  private async contaLivre(telefone: string): Promise<Usuario | undefined> {
    const conta = await this.porTelefone(telefone);
    if (!conta) return undefined;
    const [ligado] = await this.db.select().from(gestores).where(eq(gestores.usuarioId, conta.id));
    if (ligado) throw new ConflictException('Este celular já é de um gestor.');
    if (conta.papel !== 'cliente')
      throw new ConflictException('Este celular já tem outra conta no PedeAí (de restaurante, equipe ou entregador).');
    return conta;
  }
}

const outroAcesso = (u: Usuario) => u.papel !== 'gestor' && u.papel !== 'cliente';

function nomeValido(nome: string): string {
  if (nome.trim().length < 3) throw new BadRequestException('Informe o nome do gestor.');
  return nome.trim();
}

function publicar(g: Gestor, u: Usuario) {
  return { id: g.id, nome: u.nome, telefone: u.telefone, habilitado: g.habilitado, criadoEm: g.criadoEm };
}
