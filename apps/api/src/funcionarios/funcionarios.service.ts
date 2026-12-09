import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CARGOS, type Cargo, normalizarTelefone } from '@pedeai/shared';
import { gerarHashSenha, senhaValida } from '../auth/auth.service.js';
import { and, asc, eq } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { funcionarios, usuarios } from '../db/schema.js';

export { CARGOS, type Cargo };

/** Comissão máxima aceita para garçom (a taxa de serviço costuma ser 10%). */
const COMISSAO_MAXIMA = 30;

export interface DadosFuncionario {
  nome: string;
  telefone: string | null;
  cargo: Cargo;
  cargoDescricao: string | null;
  /** Descrição da função, em texto livre. */
  funcaoDescricao: string | null;
  endereco: string | null;
  /** Em %, ex.: 10 ou 2,5. Só vale para garçom. */
  comissaoPercentual: number | null;
  fotoUrl: string | null;
  /** false = desabilitado: não entra no painel nem é escolhido como garçom. */
  habilitado?: boolean;
}

type Funcionario = typeof funcionarios.$inferSelect;

/** Equipe do restaurante: cargos e comissão dos garçons. */
@Injectable()
export class FuncionariosService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string) {
    const lista = await this.db
      .select()
      .from(funcionarios)
      .where(and(eq(funcionarios.restauranteId, restauranteId), eq(funcionarios.ativo, true)))
      .orderBy(asc(funcionarios.nome));
    return lista.map(publicarFuncionario);
  }

  async criar(restauranteId: string, dados: DadosFuncionario, senha?: string) {
    const valores = paraBanco(dados);
    const usuarioId = senha ? await this.contaDeAcesso(valores.nome, valores.telefone, senha, null) : null;
    const [f] = await this.db
      .insert(funcionarios)
      .values({ restauranteId, ...valores, usuarioId })
      .returning();
    return publicarFuncionario(f!);
  }

  async atualizar(restauranteId: string, id: string, mudancas: Partial<DadosFuncionario>, senha?: string | null) {
    const registro = await this.doRestaurante(restauranteId, id);
    const dados = { ...publicarFuncionario(registro), ...mudancas } as DadosFuncionario;
    const valores = paraBanco(dados);
    let usuarioId = registro.usuarioId;
    if (senha === null) {
      // Tirar o acesso: a conta continua existindo, mas sem senha e sem ligação com o restaurante.
      if (usuarioId)
        await this.db.update(usuarios).set({ senhaHash: null, papel: 'cliente' }).where(eq(usuarios.id, usuarioId));
      usuarioId = null;
    } else if (senha || (usuarioId && valores.telefone)) {
      usuarioId = await this.contaDeAcesso(valores.nome, valores.telefone, senha, usuarioId);
    }
    const [f] = await this.db
      .update(funcionarios)
      .set({ ...valores, usuarioId, ...(mudancas.habilitado === undefined ? {} : { habilitado: mudancas.habilitado }) })
      .where(eq(funcionarios.id, id))
      .returning();
    return publicarFuncionario(f!);
  }

  async remover(restauranteId: string, id: string) {
    const f = await this.doRestaurante(restauranteId, id);
    // Mantém o registro para o histórico de comissões, mas tira o acesso ao painel.
    if (f.usuarioId)
      await this.db.update(usuarios).set({ senhaHash: null, papel: 'cliente' }).where(eq(usuarios.id, f.usuarioId));
    await this.db.update(funcionarios).set({ ativo: false, usuarioId: null }).where(eq(funcionarios.id, id));
  }

  /**
   * Conta para o profissional entrar com o celular e a senha. Usa a conta que já existe no celular
   * (de cliente, por exemplo); não mexe em conta de dono, admin, entregador ou de outro restaurante.
   */
  private async contaDeAcesso(nome: string, telefone: string | null, senha: string | undefined, atual: string | null) {
    if (!telefone) throw new BadRequestException('Para entrar no painel, o profissional precisa de um celular.');
    const [dono] = await this.db.select().from(usuarios).where(eq(usuarios.telefone, telefone)).limit(1);
    if (dono && dono.id !== atual) {
      const [ligado] = await this.db
        .select({ id: funcionarios.id })
        .from(funcionarios)
        .where(and(eq(funcionarios.usuarioId, dono.id), eq(funcionarios.ativo, true)))
        .limit(1);
      if (ligado || !['cliente', 'funcionario'].includes(dono.papel)) {
        throw new ConflictException(
          'Este celular já tem outra conta no PedeAí (de restaurante, entregador ou outra equipe).',
        );
      }
    }
    const senhaHash = senha ? await gerarHashSenha(senhaValida(senha)) : undefined;
    const conta =
      dono ?? (atual ? (await this.db.select().from(usuarios).where(eq(usuarios.id, atual)))[0] : undefined);
    if (conta) {
      if (atual && conta.id !== atual) {
        // Trocou o celular para o de outra conta de cliente: a conta antiga perde o acesso.
        await this.db.update(usuarios).set({ senhaHash: null, papel: 'cliente' }).where(eq(usuarios.id, atual));
      }
      if (!senhaHash && !conta.senhaHash)
        throw new BadRequestException('Crie uma senha para o profissional entrar no painel.');
      await this.db
        .update(usuarios)
        .set({
          nome,
          telefone,
          papel: 'funcionario',
          ...(senhaHash ? { senhaHash, tentativasSenha: 0, senhaTravadaAte: null } : {}),
        })
        .where(eq(usuarios.id, conta.id));
      return conta.id;
    }
    if (!senhaHash) throw new BadRequestException('Crie uma senha para o profissional entrar no painel.');
    const [nova] = await this.db
      .insert(usuarios)
      .values({ nome, telefone, papel: 'funcionario', senhaHash })
      .returning();
    return nova!.id;
  }

  async doRestaurante(restauranteId: string, id: string): Promise<Funcionario> {
    if (!idValido(id)) throw new NotFoundException('Funcionário não encontrado.');
    const [f] = await this.db
      .select()
      .from(funcionarios)
      .where(and(eq(funcionarios.id, id), eq(funcionarios.restauranteId, restauranteId), eq(funcionarios.ativo, true)))
      .limit(1);
    if (!f) throw new NotFoundException('Funcionário não encontrado.');
    return f;
  }

  /** Garçom ativo do restaurante; usado nas mesas e nos pedidos. */
  async garcom(restauranteId: string, id: string): Promise<Funcionario> {
    const f = await this.doRestaurante(restauranteId, id);
    if (!f.habilitado) throw new BadRequestException(`${f.nome} está desabilitado. Habilite na tela Profissionais.`);
    if (f.cargo !== 'garcom') throw new BadRequestException(`${f.nome} não está cadastrado como garçom.`);
    return f;
  }
}

function paraBanco(d: DadosFuncionario) {
  if (!CARGOS.includes(d.cargo)) throw new BadRequestException('Cargo inválido.');
  let telefone: string | null = null;
  if (d.telefone) {
    telefone = normalizarTelefone(d.telefone);
    if (!telefone) throw new BadRequestException('Telefone inválido. Use o celular com DDD, ex.: (27) 99999-0000.');
  }
  if (d.cargo === 'outro' && !d.cargoDescricao?.trim()) throw new BadRequestException('Informe o nome do cargo.');
  const garcom = d.cargo === 'garcom';
  if (d.comissaoPercentual !== null && d.comissaoPercentual !== undefined) {
    if (!garcom) throw new BadRequestException('Só o cargo de garçom tem comissão.');
    if (d.comissaoPercentual < 0 || d.comissaoPercentual > COMISSAO_MAXIMA) {
      throw new BadRequestException(`A comissão deve ficar entre 0% e ${COMISSAO_MAXIMA}%.`);
    }
  }
  return {
    nome: d.nome,
    telefone,
    cargo: d.cargo,
    cargoDescricao: d.cargo === 'outro' ? d.cargoDescricao!.trim() : null,
    funcaoDescricao: d.funcaoDescricao?.trim() || null,
    endereco: d.endereco?.trim() || null,
    comissaoPontosBase: garcom && d.comissaoPercentual ? Math.round(d.comissaoPercentual * 100) : null,
    fotoUrl: d.fotoUrl,
  };
}

export function publicarFuncionario(f: Funcionario) {
  return {
    id: f.id,
    nome: f.nome,
    telefone: f.telefone,
    cargo: f.cargo as Cargo,
    cargoDescricao: f.cargoDescricao,
    funcaoDescricao: f.funcaoDescricao,
    endereco: f.endereco,
    comissaoPercentual: f.comissaoPontosBase === null ? null : f.comissaoPontosBase / 100,
    fotoUrl: f.fotoUrl,
    /** Tem celular e senha para entrar no painel. */
    temAcesso: !!f.usuarioId,
    habilitado: f.habilitado,
  };
}
