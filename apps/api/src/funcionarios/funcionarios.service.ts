import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  AREAS,
  type Area,
  areasDoProfissional,
  CARGOS,
  type Cargo,
  type FuncaoCriada,
  normalizarTelefone,
  bloqueadoAte,
  horarioDeBloqueioValido,
  type PeriodoBloqueado,
  type PermissoesCargos,
} from '@pedeai/shared';
import { gerarHashSenha, senhaValida } from '../auth/auth.service.js';
import { and, asc, count, desc, eq, gt, inArray, isNull, ne, or } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { mesAnterior, mesAtual } from '../comum/meses.js';
import { DB, type Db } from '../db/db.js';
import { bloqueiosProfissional, despesas, entregadores, funcionarios, restaurantes, usuarios } from '../db/schema.js';

import { type Bloqueio, horarioDeBrasilia, periodoDoBloqueio, profissionaisBloqueados } from './bloqueios.js';

export { CARGOS, type Cargo };

/** Comissão máxima aceita para garçom (a taxa de serviço costuma ser 10%). */
const COMISSAO_MAXIMA = 30;
/** Bloqueios que ainda valem, por profissional. */
const MAX_BLOQUEIOS = 60;

export interface DadosFuncionario {
  nome: string;
  telefone: string | null;
  cargo: Cargo;
  cargoDescricao: string | null;
  /** Função criada pelo dono; o nome dela vira o nome do cargo. */
  funcaoId?: string | null;
  /** Descrição da função, em texto livre. */
  funcaoDescricao: string | null;
  /** Acessos ao painel só desta pessoa. null = segue os da função. */
  areas?: Area[] | null;
  endereco: string | null;
  /** Em %, ex.: 10 ou 2,5. Só vale para garçom. */
  comissaoPercentual: number | null;
  /** Salário por mês; entra sozinho nas despesas fixas. null = sem salário. */
  salarioCentavos?: number | null;
  fotoUrl: string | null;
  /** false = desabilitado: não entra no painel nem é escolhido como garçom. */
  habilitado?: boolean;
  /** Só para entregador: a moto aparece para o cliente quando o pedido sai. */
  marcaMoto?: string | null;
  modeloMoto?: string | null;
}

type Funcionario = typeof funcionarios.$inferSelect;
type AcessosDaLoja = { funcoes: FuncaoCriada[]; permissoes: PermissoesCargos | null };
type Entregador = typeof entregadores.$inferSelect;

/** Equipe do restaurante: cargos e comissão dos garçons. */
@Injectable()
export class FuncionariosService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string) {
    const lista = await this.db
      .select({ f: funcionarios, e: entregadores })
      .from(funcionarios)
      .leftJoin(entregadores, eq(entregadores.id, funcionarios.entregadorId))
      .where(and(eq(funcionarios.restauranteId, restauranteId), eq(funcionarios.ativo, true)))
      .orderBy(asc(funcionarios.nome));
    const loja = await this.loja(restauranteId);
    const bloqueios = await this.bloqueiosQueValem(lista.map(({ f }) => f.id));
    return lista.map(({ f, e }) => {
      const dele = bloqueios.filter((b) => b.funcionarioId === f.id);
      return {
        ...publicarFuncionario(f, e, loja),
        /** Bloqueado agora: até quando. null = disponível. */
        bloqueadoAte: bloqueadoAte(dele.map(periodoDoBloqueio)),
        bloqueios: dele.map(publicarBloqueio),
      };
    });
  }

  /** Bloqueios que ainda valem: os recorrentes e os pontuais que não terminaram. */
  private async bloqueiosQueValem(ids: string[]): Promise<Bloqueio[]> {
    if (!ids.length) return [];
    return this.db
      .select()
      .from(bloqueiosProfissional)
      .where(
        and(
          inArray(bloqueiosProfissional.funcionarioId, ids),
          or(isNull(bloqueiosProfissional.fim), gt(bloqueiosProfissional.fim, new Date())),
        ),
      )
      .orderBy(asc(bloqueiosProfissional.inicio), asc(bloqueiosProfissional.dia), asc(bloqueiosProfissional.de));
  }

  /** O dono bloqueia horários do profissional: um período só, ou os mesmos dias toda semana. */
  async bloquear(restauranteId: string, id: string, periodos: PeriodoBloqueado[], motivo: string | null) {
    const f = await this.doRestaurante(restauranteId, id);
    for (const p of periodos) {
      if ('inicio' in p) {
        if (p.inicio >= p.fim) throw new BadRequestException('O fim do bloqueio precisa ser depois do começo.');
        if (p.fim.getTime() <= Date.now()) throw new BadRequestException('Este período já passou.');
      } else if (!horarioDeBloqueioValido(p.de, p.ate)) {
        throw new BadRequestException('Horário inválido. Use o formato 12:00, com o fim diferente do começo.');
      }
    }
    const [{ atuais }] = await this.db
      .select({ atuais: count() })
      .from(bloqueiosProfissional)
      .where(
        and(
          eq(bloqueiosProfissional.funcionarioId, f.id),
          or(isNull(bloqueiosProfissional.fim), gt(bloqueiosProfissional.fim, new Date())),
        ),
      );
    if (atuais + periodos.length > MAX_BLOQUEIOS)
      throw new ConflictException(`${f.nome} já tem muitos bloqueios. Exclua os que não usa mais.`);
    const novos = await this.db
      .insert(bloqueiosProfissional)
      .values(periodos.map((p) => ({ funcionarioId: f.id, ...p, motivo })))
      .returning();
    return novos.map(publicarBloqueio);
  }

  async desbloquear(restauranteId: string, id: string, bloqueioId: string) {
    const f = await this.doRestaurante(restauranteId, id);
    const apagados = idValido(bloqueioId)
      ? await this.db
          .delete(bloqueiosProfissional)
          .where(and(eq(bloqueiosProfissional.id, bloqueioId), eq(bloqueiosProfissional.funcionarioId, f.id)))
          .returning()
      : [];
    if (!apagados.length) throw new NotFoundException('Bloqueio não encontrado.');
  }

  async criar(restauranteId: string, dados: DadosFuncionario, senha?: string) {
    const loja = await this.loja(restauranteId);
    const valores = paraBanco(dados, loja.funcoes);
    if (valores.cargo === 'entregador') await this.celularDeEntregadorLivre(restauranteId, valores.telefone!, null);
    const usuarioId = senha ? await this.contaDeAcesso(valores.nome, valores.telefone, senha, null) : null;
    const [f] = await this.db
      .insert(funcionarios)
      .values({ restauranteId, ...valores, usuarioId })
      .returning();
    await this.lancarSalario(f!);
    return publicarFuncionario(f!, await this.sincronizarEntregador(f!, dados), loja);
  }

  async atualizar(restauranteId: string, id: string, mudancas: Partial<DadosFuncionario>, senha?: string | null) {
    const registro = await this.doRestaurante(restauranteId, id);
    const dados = { ...publicarFuncionario(registro), ...mudancas } as DadosFuncionario;
    const loja = await this.loja(restauranteId);
    const valores = paraBanco(dados, loja.funcoes);
    if (valores.cargo === 'entregador') await this.celularDeEntregadorLivre(restauranteId, valores.telefone!, registro);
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
    if (f!.salarioCentavos !== registro.salarioCentavos || f!.nome !== registro.nome) await this.lancarSalario(f!);
    return publicarFuncionario(f!, await this.sincronizarEntregador(f!, mudancas), loja);
  }

  async remover(restauranteId: string, id: string) {
    const f = await this.doRestaurante(restauranteId, id);
    // Mantém o registro para o histórico de comissões, mas tira o acesso ao painel.
    if (f.usuarioId)
      await this.db.update(usuarios).set({ senhaHash: null, papel: 'cliente' }).where(eq(usuarios.id, f.usuarioId));
    const [removido] = await this.db
      .update(funcionarios)
      .set({ ativo: false, usuarioId: null })
      .where(eq(funcionarios.id, id))
      .returning();
    await this.db.delete(bloqueiosProfissional).where(eq(bloqueiosProfissional.funcionarioId, id));
    await this.sincronizarEntregador(removido!, {});
    await this.lancarSalario(removido!);
  }

  /**
   * Mantém o salário nas despesas fixas (folha de pagamento), sem o dono precisar lançar todo mês. Mudou o valor:
   * o novo vale deste mês em diante e os meses passados ficam como estavam. Tirou o salário ou removeu o
   * profissional: este mês ainda conta, e do próximo em diante não. Salário informado neste mesmo mês e apagado
   * é correção de erro, e sai da folha.
   */
  private async lancarSalario(f: Funcionario, mes = mesAtual()) {
    const descricao = `Salário de ${f.nome}`.slice(0, 120);
    const [ultimo] = await this.db
      .select()
      .from(despesas)
      .where(eq(despesas.funcionarioId, f.id))
      .orderBy(desc(despesas.data))
      .limit(1);
    const vale = !!ultimo && (!ultimo.fimMes || ultimo.fimMes >= mes);
    const comecouAgora = !!ultimo && ultimo.data.slice(0, 7) === mes;
    const salario = f.ativo ? f.salarioCentavos : null;
    const mudarUltimo = (campos: Partial<typeof despesas.$inferInsert>) =>
      this.db.update(despesas).set(campos).where(eq(despesas.id, ultimo!.id));
    if (!salario) {
      if (vale && comecouAgora && f.ativo) await this.db.delete(despesas).where(eq(despesas.id, ultimo.id));
      else if (vale && !ultimo.fimMes) await mudarUltimo({ fimMes: mes });
      return;
    }
    if (vale && (comecouAgora || ultimo.valorCentavos === salario)) {
      await mudarUltimo({ valorCentavos: salario, descricao, fimMes: null });
      return;
    }
    if (vale) await mudarUltimo({ fimMes: mesAnterior(mes) });
    await this.db.insert(despesas).values({
      restauranteId: f.restauranteId,
      funcionarioId: f.id,
      descricao,
      categoria: 'folha',
      tipo: 'fixa',
      valorCentavos: salario,
      data: `${mes}-01`,
    });
  }

  /** Funções criadas e acessos das funções padrão da loja. */
  private async loja(restauranteId: string): Promise<AcessosDaLoja> {
    const [r] = await this.db
      .select({ funcoes: restaurantes.funcoes, permissoes: restaurantes.permissoesCargos })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId))
      .limit(1);
    return { funcoes: r?.funcoes ?? [], permissoes: r?.permissoes ?? null };
  }

  /** Não deixa dois profissionais da loja serem entregadores com o mesmo celular. */
  private async celularDeEntregadorLivre(restauranteId: string, telefone: string, atual: Funcionario | null) {
    const [outro] = await this.db
      .select({ id: funcionarios.id })
      .from(funcionarios)
      .innerJoin(entregadores, eq(entregadores.id, funcionarios.entregadorId))
      .where(
        and(
          eq(funcionarios.restauranteId, restauranteId),
          eq(funcionarios.ativo, true),
          eq(entregadores.telefone, telefone),
          ...(atual ? [ne(funcionarios.id, atual.id)] : []),
        ),
      )
      .limit(1);
    if (outro) throw new ConflictException('Já existe um entregador com este celular na equipe.');
  }

  /**
   * Quem tem o cargo de entregador, habilitado, aparece para despachar os pedidos e entra no app do entregador.
   * Mudou de cargo, foi desabilitado ou removido: sai da lista, mas o registro fica para o histórico dos pedidos.
   */
  private async sincronizarEntregador(f: Funcionario, moto: Pick<DadosFuncionario, 'marcaMoto' | 'modeloMoto'>) {
    const ligado = f.entregadorId
      ? (await this.db.select().from(entregadores).where(eq(entregadores.id, f.entregadorId)))[0]
      : undefined;
    if (!(f.ativo && f.habilitado && f.cargo === 'entregador' && f.telefone)) {
      if (ligado?.ativo) await this.db.update(entregadores).set({ ativo: false }).where(eq(entregadores.id, ligado.id));
      return ligado ?? null;
    }
    const dados = {
      nome: f.nome,
      telefone: f.telefone,
      fotoUrl: f.fotoUrl,
      ativo: true,
      ...(moto.marcaMoto !== undefined ? { marcaMoto: moto.marcaMoto?.trim() || null } : {}),
      ...(moto.modeloMoto !== undefined ? { modeloMoto: moto.modeloMoto?.trim() || null } : {}),
    };
    // Um entregador antigo com o mesmo celular (da tela que existia antes) é reaproveitado.
    const [mesmoCelular] = await this.db
      .select()
      .from(entregadores)
      .where(and(eq(entregadores.restauranteId, f.restauranteId), eq(entregadores.telefone, f.telefone)))
      .limit(1);
    let registro: Entregador | undefined;
    if (mesmoCelular && mesmoCelular.id !== ligado?.id) {
      if (ligado?.ativo) await this.db.update(entregadores).set({ ativo: false }).where(eq(entregadores.id, ligado.id));
      [registro] = await this.db
        .update(entregadores)
        .set(dados)
        .where(eq(entregadores.id, mesmoCelular.id))
        .returning();
    } else if (ligado) {
      [registro] = await this.db.update(entregadores).set(dados).where(eq(entregadores.id, ligado.id)).returning();
    } else {
      [registro] = await this.db
        .insert(entregadores)
        .values({ restauranteId: f.restauranteId, ...dados })
        .returning();
    }
    if (registro!.id !== f.entregadorId) {
      await this.db.update(funcionarios).set({ entregadorId: registro!.id }).where(eq(funcionarios.id, f.id));
    }
    return registro!;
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

  /** Garçom que pode atender agora: fora dos horários bloqueados. */
  async garcomDisponivel(restauranteId: string, id: string): Promise<Funcionario> {
    const f = await this.garcom(restauranteId, id);
    const ate = (await profissionaisBloqueados(this.db, [f.id])).get(f.id);
    if (ate) throw new ConflictException(`${f.nome} está com o horário bloqueado até ${horarioDeBrasilia(ate)}.`);
    return f;
  }
}

function paraBanco(d: DadosFuncionario, funcoes: FuncaoCriada[]) {
  // Com uma função criada pelo dono, o cargo é "outro" e o nome é o da função.
  const funcao = d.funcaoId ? funcoes.find((f) => f.id === d.funcaoId) : undefined;
  if (d.funcaoId && !funcao && d.cargo === 'outro') throw new BadRequestException('Função não encontrada.');
  if (funcao && (d.cargo === 'outro' || !d.cargo)) d = { ...d, cargo: 'outro', cargoDescricao: funcao.nome };
  const funcaoId = d.cargo === 'outro' && funcao ? funcao.id : null;
  if (!CARGOS.includes(d.cargo)) throw new BadRequestException('Cargo inválido.');
  let telefone: string | null = null;
  if (d.telefone) {
    telefone = normalizarTelefone(d.telefone);
    if (!telefone) throw new BadRequestException('Telefone inválido. Use o celular com DDD, ex.: (27) 99999-0000.');
  }
  if (d.cargo === 'outro' && !d.cargoDescricao?.trim()) throw new BadRequestException('Informe o nome do cargo.');
  if (d.cargo === 'entregador' && !telefone) {
    throw new BadRequestException('Informe o celular do entregador: ele é usado para entrar no app de entregas.');
  }
  const garcom = d.cargo === 'garcom';
  if (d.comissaoPercentual !== null && d.comissaoPercentual !== undefined) {
    if (!garcom) throw new BadRequestException('Só o cargo de garçom tem comissão.');
    if (d.comissaoPercentual < 0 || d.comissaoPercentual > COMISSAO_MAXIMA) {
      throw new BadRequestException(`A comissão deve ficar entre 0% e ${COMISSAO_MAXIMA}%.`);
    }
  }
  if (d.salarioCentavos != null && (d.salarioCentavos < 1 || d.salarioCentavos > 100_000_000)) {
    throw new BadRequestException('Salário inválido. Informe o valor por mês, ou deixe em branco.');
  }
  return {
    nome: d.nome,
    telefone,
    cargo: d.cargo,
    cargoDescricao: d.cargo === 'outro' ? d.cargoDescricao!.trim() : null,
    funcaoId,
    funcaoDescricao: d.funcaoDescricao?.trim() || null,
    areas: d.areas ? AREAS.filter((a) => d.areas!.includes(a)) : null,
    endereco: d.endereco?.trim() || null,
    comissaoPontosBase: garcom && d.comissaoPercentual ? Math.round(d.comissaoPercentual * 100) : null,
    salarioCentavos: d.salarioCentavos ?? null,
    fotoUrl: d.fotoUrl,
  };
}

function publicarBloqueio({ id, inicio, fim, dia, de, ate, motivo }: Bloqueio) {
  return { id, inicio, fim, dia, de, ate, motivo };
}

export function publicarFuncionario(f: Funcionario, entregador?: Entregador | null, loja?: AcessosDaLoja) {
  return {
    id: f.id,
    nome: f.nome,
    telefone: f.telefone,
    cargo: f.cargo as Cargo,
    cargoDescricao: f.cargoDescricao,
    funcaoId: f.funcaoId,
    funcaoDescricao: f.funcaoDescricao,
    /** Acessos escolhidos só para esta pessoa; null = segue a função. */
    areas: f.areas ?? null,
    /** O que a pessoa acessa de fato no painel. */
    ...(loja
      ? { acessos: areasDoProfissional(f.cargo as Cargo, f.funcaoId, loja.permissoes, loja.funcoes, f.areas) }
      : {}),
    endereco: f.endereco,
    comissaoPercentual: f.comissaoPontosBase === null ? null : f.comissaoPontosBase / 100,
    salarioCentavos: f.salarioCentavos,
    fotoUrl: f.fotoUrl,
    /** Tem celular e senha para entrar no painel. */
    temAcesso: !!f.usuarioId,
    habilitado: f.habilitado,
    /** Cadastro de entregador ligado (cargo entregador): usado no extrato do que ele tem a receber. */
    entregadorId: f.entregadorId ?? null,
    marcaMoto: entregador?.marcaMoto ?? null,
    modeloMoto: entregador?.modeloMoto ?? null,
  };
}
