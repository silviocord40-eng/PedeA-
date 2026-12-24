import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { despesas, fornecedores } from '../db/schema.js';
import { FornecedoresService, publicarFornecedor } from './fornecedores.service.js';

export const CATEGORIAS_DESPESA = [
  'aluguel',
  'folha',
  'agua',
  'luz',
  'gas',
  'internet',
  'impostos',
  'fornecedores',
  'manutencao',
  'marketing',
  'taxas',
  'outros',
] as const;
export type CategoriaDespesa = (typeof CATEGORIAS_DESPESA)[number];

export interface DadosDespesa {
  descricao: string;
  categoria: CategoriaDespesa;
  valorCentavos: number;
  tipo: 'fixa' | 'avulsa';
  /** Avulsa: AAAA-MM-DD. Fixa: AAAA-MM (mês de início) ou AAAA-MM-DD (usa o mês). */
  data: string;
  /** Só fixa: último mês (AAAA-MM). null = sem fim. */
  fimMes?: string | null;
  /** Fornecedor cadastrado (compra com nota fiscal). */
  fornecedorId?: string | null;
  /** Número da nota fiscal. O valor da NF é o valor da despesa. */
  numeroNf?: string | null;
}

type Despesa = typeof despesas.$inferSelect;

/** Meses (AAAA-MM) de `de` até `ate`, inclusive. */
function mesesEntre(de: string, ate: string): string[] {
  const meses: string[] = [];
  let [ano, mes] = de.split('-').map(Number) as [number, number];
  for (let atual = de; atual <= ate; atual = `${ano}-${String(mes).padStart(2, '0')}`) {
    meses.push(atual);
    mes += 1;
    if (mes > 12) [ano, mes] = [ano + 1, 1];
  }
  return meses;
}

/** Despesas do restaurante e o quanto elas pesam num período. */
@Injectable()
export class DespesasService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly fornecedoresService: FornecedoresService,
  ) {}

  /**
   * Despesas que valem no mês (AAAA-MM): as fixas ativas e as avulsas daquele mês. Os salários vêm do cadastro dos
   * profissionais; para quem não é o dono, aparecem somados numa linha só, sem o salário de cada um.
   */
  async doMes(restauranteId: string, mes: string, verSalarios = true) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new BadRequestException('Mês inválido. Use AAAA-MM.');
    const todas = await this.todas(restauranteId);
    const lista = todas
      .filter((d) =>
        d.tipo === 'avulsa' ? d.data.startsWith(mes) : d.data.slice(0, 7) <= mes && (!d.fimMes || d.fimMes >= mes),
      )
      .sort((a, b) => (a.tipo === b.tipo ? b.data.localeCompare(a.data) : a.tipo === 'fixa' ? -1 : 1));
    // Nome e CNPJ do fornecedor de cada despesa (inclusive de fornecedor já removido da lista).
    const ids = [...new Set(lista.map((d) => d.fornecedorId).filter((id): id is string => !!id))];
    const deles = ids.length ? await this.db.select().from(fornecedores).where(inArray(fornecedores.id, ids)) : [];
    return {
      mes,
      totalCentavos: lista.reduce((t, d) => t + d.valorCentavos, 0),
      despesas: (verSalarios ? lista : somarSalarios(lista)).map((d) => {
        const f = deles.find((x) => x.id === d.fornecedorId);
        return { ...publicar(d), fornecedor: f ? publicarFornecedor(f) : null };
      }),
    };
  }

  async criar(restauranteId: string, dados: DadosDespesa) {
    if (dados.fornecedorId) await this.fornecedoresService.doRestaurante(restauranteId, dados.fornecedorId);
    const [d] = await this.db
      .insert(despesas)
      .values({ restauranteId, ...paraBanco(dados) })
      .returning();
    return publicar(d!);
  }

  async editar(restauranteId: string, id: string, mudancas: Partial<DadosDespesa>) {
    const atual = await this.doRestaurante(restauranteId, id);
    naoEhSalario(atual);
    if (mudancas.fornecedorId && mudancas.fornecedorId !== atual.fornecedorId) {
      await this.fornecedoresService.doRestaurante(restauranteId, mudancas.fornecedorId);
    }
    const dados = paraBanco({ ...publicar(atual), ...mudancas } as DadosDespesa);
    const [d] = await this.db.update(despesas).set(dados).where(eq(despesas.id, id)).returning();
    return publicar(d!);
  }

  async remover(restauranteId: string, id: string) {
    naoEhSalario(await this.doRestaurante(restauranteId, id));
    await this.db.delete(despesas).where(eq(despesas.id, id));
  }

  /**
   * Total de despesas entre dois dias (AAAA-MM-DD, inclusive). A fixa entra com o valor cheio em cada
   * mês do período em que ela vale, mesmo que o período pegue só alguns dias daquele mês.
   */
  async noPeriodo(restauranteId: string, de: string, ate: string) {
    const todas = await this.todas(restauranteId);
    const porCategoria = new Map<string, number>();
    const somar = (categoria: string, valor: number) =>
      porCategoria.set(categoria, (porCategoria.get(categoria) ?? 0) + valor);
    // Linhas do relatório: cada despesa fixa sai sozinha, pela descrição (aluguel, folha...);
    // os salários dos profissionais saem somados, sem mostrar o de cada um; as avulsas são somadas por categoria.
    type Linha = { rotulo: string | null; categoria: string; tipo: 'fixa' | 'avulsa'; valor: number };
    const linhas = new Map<string, Linha>();
    const somarLinha = (chave: string, linha: Omit<Linha, 'valor'>, valor: number) => {
      const atual = linhas.get(chave) ?? { ...linha, valor: 0 };
      atual.valor += valor;
      linhas.set(chave, atual);
    };
    const meses = mesesEntre(de.slice(0, 7), ate.slice(0, 7));
    for (const d of todas) {
      if (d.tipo === 'avulsa') {
        if (d.data >= de && d.data <= ate) {
          somar(d.categoria, d.valorCentavos);
          somarLinha(`avulsa:${d.categoria}`, { rotulo: null, categoria: d.categoria, tipo: 'avulsa' }, d.valorCentavos);
        }
        continue;
      }
      // Fixa: valor total em cada mês do período em que ela vale.
      const inicio = d.data.slice(0, 7);
      const valor = meses.filter((mes) => mes >= inicio && (!d.fimMes || mes <= d.fimMes)).length * d.valorCentavos;
      if (valor > 0) {
        somar(d.categoria, valor);
        const rotulo = d.funcionarioId ? SALARIOS : d.descricao.trim();
        somarLinha(`fixa:${rotulo.toLocaleLowerCase('pt-BR')}`, { rotulo, categoria: d.categoria, tipo: 'fixa' }, valor);
      }
    }
    const detalhadas = [...linhas.values()]
      .map(({ valor, ...l }) => ({ ...l, valorCentavos: Math.round(valor) }))
      .filter((l) => l.valorCentavos > 0)
      .sort((a, b) => (a.tipo === b.tipo ? b.valorCentavos - a.valorCentavos : a.tipo === 'fixa' ? -1 : 1));
    const categorias = [...porCategoria.entries()]
      .map(([categoria, v]) => ({ categoria, valorCentavos: Math.round(v) }))
      .filter((c) => c.valorCentavos > 0)
      .sort((a, b) => b.valorCentavos - a.valorCentavos);
    return {
      totalCentavos: categorias.reduce((t, c) => t + c.valorCentavos, 0),
      porCategoria: categorias,
      detalhadas,
      cadastradas: todas.length,
    };
  }

  private todas(restauranteId: string) {
    return this.db.select().from(despesas).where(eq(despesas.restauranteId, restauranteId));
  }

  private async doRestaurante(restauranteId: string, id: string): Promise<Despesa> {
    if (!idValido(id)) throw new NotFoundException('Despesa não encontrada.');
    const [d] = await this.db
      .select()
      .from(despesas)
      .where(and(eq(despesas.id, id), eq(despesas.restauranteId, restauranteId)))
      .limit(1);
    if (!d) throw new NotFoundException('Despesa não encontrada.');
    return d;
  }
}

/** Nome da linha que junta os salários dos profissionais. */
const SALARIOS = 'Salários da equipe';

function somarSalarios(lista: Despesa[]): Despesa[] {
  const salarios = lista.filter((d) => d.funcionarioId);
  if (salarios.length === 0) return lista;
  const junto = {
    ...salarios[0]!,
    id: 'salarios',
    descricao: SALARIOS,
    valorCentavos: salarios.reduce((t, d) => t + d.valorCentavos, 0),
    data: salarios.map((d) => d.data).sort()[0]!,
    fimMes: null,
  };
  return [junto, ...lista.filter((d) => !d.funcionarioId)];
}

function naoEhSalario(d: Despesa) {
  if (d.funcionarioId)
    throw new ConflictException('Este salário vem do cadastro do profissional. Para mudar, vá em Profissionais.');
}

function paraBanco(d: DadosDespesa) {
  const descricao = d.descricao?.trim();
  if (!descricao) throw new BadRequestException('Informe a descrição da despesa.');
  if (descricao.length > 120) throw new BadRequestException('Descrição muito longa.');
  if (!CATEGORIAS_DESPESA.includes(d.categoria)) throw new BadRequestException('Categoria inválida.');
  if (!Number.isInteger(d.valorCentavos) || d.valorCentavos <= 0 || d.valorCentavos > 100_000_000) {
    throw new BadRequestException('Informe um valor maior que zero.');
  }
  if (d.tipo !== 'fixa' && d.tipo !== 'avulsa') throw new BadRequestException('Tipo deve ser fixa ou avulsa.');
  const numeroNf = d.numeroNf?.trim() || null;
  if (numeroNf && !/^[\w./-]{1,30}$/.test(numeroNf)) {
    throw new BadRequestException('Número da NF inválido: use até 30 letras e números.');
  }
  const nota = { fornecedorId: d.fornecedorId ?? null, numeroNf };
  const dia = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (d.tipo === 'avulsa') {
    if (!dia.test(d.data)) throw new BadRequestException('Informe a data do gasto (AAAA-MM-DD).');
    return {
      descricao,
      categoria: d.categoria,
      valorCentavos: d.valorCentavos,
      tipo: d.tipo,
      data: d.data,
      fimMes: null,
      ...nota,
    };
  }
  const inicio = d.data.slice(0, 7);
  if (!mes.test(inicio)) throw new BadRequestException('Informe o mês de início (AAAA-MM).');
  const fimMes = d.fimMes ?? null;
  if (fimMes !== null && (!mes.test(fimMes) || fimMes < inicio)) {
    throw new BadRequestException('O mês final deve ser igual ou depois do mês de início.');
  }
  return {
    descricao,
    categoria: d.categoria,
    valorCentavos: d.valorCentavos,
    tipo: d.tipo,
    data: `${inicio}-01`,
    fimMes,
    ...nota,
  };
}

function publicar(d: Despesa) {
  return {
    id: d.id,
    descricao: d.descricao,
    categoria: d.categoria as CategoriaDespesa,
    valorCentavos: d.valorCentavos,
    tipo: d.tipo,
    data: d.data,
    fimMes: d.fimMes,
    fornecedorId: d.fornecedorId,
    numeroNf: d.numeroNf,
    /** Lançada sozinha pelo cadastro do profissional: só muda em Profissionais. */
    salario: !!d.funcionarioId,
  };
}
