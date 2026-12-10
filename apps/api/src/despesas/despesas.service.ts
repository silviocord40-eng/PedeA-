import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { despesas } from '../db/schema.js';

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
}

type Despesa = typeof despesas.$inferSelect;

const diasNoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Despesas do restaurante e o quanto elas pesam num período. */
@Injectable()
export class DespesasService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Despesas que valem no mês (AAAA-MM): as fixas ativas e as avulsas daquele mês. */
  async doMes(restauranteId: string, mes: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new BadRequestException('Mês inválido. Use AAAA-MM.');
    const todas = await this.todas(restauranteId);
    const lista = todas
      .filter((d) =>
        d.tipo === 'avulsa' ? d.data.startsWith(mes) : d.data.slice(0, 7) <= mes && (!d.fimMes || d.fimMes >= mes),
      )
      .sort((a, b) => (a.tipo === b.tipo ? b.data.localeCompare(a.data) : a.tipo === 'fixa' ? -1 : 1));
    return {
      mes,
      totalCentavos: lista.reduce((t, d) => t + d.valorCentavos, 0),
      despesas: lista.map(publicar),
    };
  }

  async criar(restauranteId: string, dados: DadosDespesa) {
    const [d] = await this.db
      .insert(despesas)
      .values({ restauranteId, ...paraBanco(dados) })
      .returning();
    return publicar(d!);
  }

  async editar(restauranteId: string, id: string, mudancas: Partial<DadosDespesa>) {
    const atual = await this.doRestaurante(restauranteId, id);
    const dados = paraBanco({ ...publicar(atual), ...mudancas } as DadosDespesa);
    const [d] = await this.db.update(despesas).set(dados).where(eq(despesas.id, id)).returning();
    return publicar(d!);
  }

  async remover(restauranteId: string, id: string) {
    await this.doRestaurante(restauranteId, id);
    await this.db.delete(despesas).where(eq(despesas.id, id));
  }

  /**
   * Total de despesas entre dois dias (AAAA-MM-DD, inclusive). A fixa entra proporcional aos dias:
   * um mês inteiro conta o valor cheio; uma semana conta 7/30 (ou 7/31) do valor.
   */
  async noPeriodo(restauranteId: string, de: string, ate: string) {
    const todas = await this.todas(restauranteId);
    const porCategoria = new Map<string, number>();
    const somar = (categoria: string, valor: number) =>
      porCategoria.set(categoria, (porCategoria.get(categoria) ?? 0) + valor);
    for (const d of todas) {
      if (d.tipo === 'avulsa') {
        if (d.data >= de && d.data <= ate) somar(d.categoria, d.valorCentavos);
        continue;
      }
      // Fixa: soma o valor de cada dia do período em que ela vale.
      let valor = 0;
      for (let t = Date.parse(`${de}T00:00:00Z`); t <= Date.parse(`${ate}T00:00:00Z`); t += 86_400_000) {
        const dia = new Date(t);
        const mes = dia.toISOString().slice(0, 7);
        if (mes < d.data.slice(0, 7) || (d.fimMes && mes > d.fimMes)) continue;
        valor += d.valorCentavos / diasNoMes(dia.getUTCFullYear(), dia.getUTCMonth() + 1);
      }
      if (valor > 0) somar(d.categoria, valor);
    }
    const categorias = [...porCategoria.entries()]
      .map(([categoria, v]) => ({ categoria, valorCentavos: Math.round(v) }))
      .filter((c) => c.valorCentavos > 0)
      .sort((a, b) => b.valorCentavos - a.valorCentavos);
    return {
      totalCentavos: categorias.reduce((t, c) => t + c.valorCentavos, 0),
      porCategoria: categorias,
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

function paraBanco(d: DadosDespesa) {
  const descricao = d.descricao?.trim();
  if (!descricao) throw new BadRequestException('Informe a descrição da despesa.');
  if (descricao.length > 120) throw new BadRequestException('Descrição muito longa.');
  if (!CATEGORIAS_DESPESA.includes(d.categoria)) throw new BadRequestException('Categoria inválida.');
  if (!Number.isInteger(d.valorCentavos) || d.valorCentavos <= 0 || d.valorCentavos > 100_000_000) {
    throw new BadRequestException('Informe um valor maior que zero.');
  }
  if (d.tipo !== 'fixa' && d.tipo !== 'avulsa') throw new BadRequestException('Tipo deve ser fixa ou avulsa.');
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
  };
}
