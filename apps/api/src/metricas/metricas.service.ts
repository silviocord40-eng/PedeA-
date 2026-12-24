import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { type ModoPedido, pagaNoLocal } from '@pedeai/shared';
import { and, desc, eq, gte, inArray, isNotNull, lt } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { DespesasService } from '../despesas/despesas.service.js';
import {
  contasMesa,
  usuarios,
  funcionarios,
  historicoStatusPedido,
  itensPedido,
  mesas,
  pedidos,
  restaurantes,
} from '../db/schema.js';

/** Pedidos que contam como venda: pagos (delivery) ou recebidos (mesa), e não cancelados/recusados. */
const VENDAS = ['pago', 'recebido', 'aceito', 'em_preparo', 'pronto', 'em_rota', 'entregue', 'servido'] as const;

/** Vila Velha fica em UTC−3 o ano todo (o Brasil não tem horário de verão desde 2019). */
const FUSO_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
const MAX_DIAS = 366;

export type ModoFiltro = 'todos' | ModoPedido;

export interface FiltroMetricas {
  de?: string;
  ate?: string;
  modo?: ModoFiltro;
}

/** Dia local (AAAA-MM-DD) de um instante. */
function diaLocal(instante: Date): string {
  return new Date(instante.getTime() - FUSO_MS).toISOString().slice(0, 10);
}

/** Início do dia local em UTC. */
function inicioDoDia(dia: string): Date {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + FUSO_MS);
}

function lerDia(valor: string | undefined, rotulo: string): string | undefined {
  if (valor === undefined || valor === '') return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor) || Number.isNaN(Date.parse(`${valor}T00:00:00Z`))) {
    throw new BadRequestException(`${rotulo} deve estar no formato AAAA-MM-DD.`);
  }
  return valor;
}

/** Lê e confere o período (padrão: últimos 30 dias, até 1 ano) e o tipo de pedido. */
function lerPeriodo(filtro: FiltroMetricas, agora: Date) {
  const ate = lerDia(filtro.ate, 'A data final') ?? diaLocal(agora);
  const de = lerDia(filtro.de, 'A data inicial') ?? diaLocal(new Date(inicioDoDia(ate).getTime() - 29 * DIA_MS));
  if (de > ate) throw new BadRequestException('A data inicial deve ser antes da final.');
  const inicio = inicioDoDia(de);
  const fim = new Date(inicioDoDia(ate).getTime() + DIA_MS);
  const dias = Math.round((fim.getTime() - inicio.getTime()) / DIA_MS);
  if (dias > MAX_DIAS) throw new BadRequestException('Escolha um período de até 1 ano.');
  const modo = filtro.modo ?? 'todos';
  if (!['todos', 'delivery', 'retirada', 'mesa', 'balcao'].includes(modo)) throw new BadRequestException('Tipo de pedido inválido.');
  return { de, ate, inicio, fim, dias, modo };
}

/**
 * Números do restaurante num período: faturamento, pedidos, ticket médio,
 * vendas por dia, por produto (quantidade, faturamento e lucro quando há custo),
 * por tipo de pedido e por forma de pagamento.
 */
@Injectable()
export class MetricasService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly despesas: DespesasService,
  ) {}

  async calcular(restauranteId: string, filtro: FiltroMetricas, agora = new Date()) {
    const { de, ate, inicio, fim, dias, modo } = lerPeriodo(filtro, agora);

    const condicoes = [
      eq(pedidos.restauranteId, restauranteId),
      gte(pedidos.criadoEm, inicio),
      lt(pedidos.criadoEm, fim),
    ];
    if (modo !== 'todos') condicoes.push(eq(pedidos.modo, modo));
    const todos = await this.db
      .select()
      .from(pedidos)
      .where(and(...condicoes));

    const vendas = todos.filter((p) => (VENDAS as readonly string[]).includes(p.status));
    const cancelados = await this.contarCancelados(
      todos.filter((p) => p.status === 'cancelado' || p.status === 'recusado'),
    );

    const linhas = vendas.length
      ? await this.db
          .select()
          .from(itensPedido)
          .where(
            inArray(
              itensPedido.pedidoId,
              vendas.map((p) => p.id),
            ),
          )
      : [];

    // ---- Resumo ----
    const faturamentoCentavos = soma(vendas, (p) => p.totalCentavos);
    const produtosCentavos = soma(vendas, (p) => p.subtotalCentavos);
    const taxasEntregaCentavos = soma(vendas, (p) => p.taxaEntregaCentavos);
    const comCusto = linhas.filter((l) => l.custoUnitarioCentavos !== null);
    const custoCentavos = soma(comCusto, (l) => l.custoUnitarioCentavos! * l.quantidade);
    const faturamentoComCusto = soma(comCusto, (l) => l.precoUnitarioCentavos * l.quantidade);

    // ---- Por dia (todos os dias do período, mesmo sem venda) ----
    const porDiaMapa = new Map<string, { faturamentoCentavos: number; pedidos: number }>();
    for (let i = 0; i < dias; i++) {
      porDiaMapa.set(diaLocal(new Date(inicio.getTime() + i * DIA_MS)), { faturamentoCentavos: 0, pedidos: 0 });
    }
    for (const p of vendas) {
      const d = porDiaMapa.get(diaLocal(p.criadoEm));
      if (d) {
        d.faturamentoCentavos += p.totalCentavos;
        d.pedidos += 1;
      }
    }

    // ---- Por hora do dia ----
    const porHora = Array.from({ length: 24 }, (_, hora) => ({ hora, pedidos: 0, faturamentoCentavos: 0 }));
    for (const p of vendas) {
      const h = new Date(p.criadoEm.getTime() - FUSO_MS).getUTCHours();
      porHora[h]!.pedidos += 1;
      porHora[h]!.faturamentoCentavos += p.totalCentavos;
    }

    // ---- Por produto ----
    const porProduto = new Map<
      string,
      {
        itemId: string | null;
        nome: string;
        quantidade: number;
        pedidos: Set<string>;
        faturamentoCentavos: number;
        custoCentavos: number;
        semCusto: number;
      }
    >();
    for (const l of linhas) {
      const chave = l.itemId ?? `nome:${l.nome}`;
      const atual = porProduto.get(chave) ?? {
        itemId: l.itemId,
        nome: l.nome,
        quantidade: 0,
        pedidos: new Set<string>(),
        faturamentoCentavos: 0,
        custoCentavos: 0,
        semCusto: 0,
      };
      atual.nome = l.nome;
      atual.quantidade += l.quantidade;
      atual.pedidos.add(l.pedidoId);
      atual.faturamentoCentavos += l.precoUnitarioCentavos * l.quantidade;
      if (l.custoUnitarioCentavos === null) atual.semCusto += l.quantidade;
      else atual.custoCentavos += l.custoUnitarioCentavos * l.quantidade;
      porProduto.set(chave, atual);
    }
    const produtos = [...porProduto.values()]
      .map((p) => {
        const temCusto = p.semCusto === 0;
        const lucroCentavos = temCusto ? p.faturamentoCentavos - p.custoCentavos : null;
        return {
          itemId: p.itemId,
          nome: p.nome,
          quantidade: p.quantidade,
          pedidos: p.pedidos.size,
          faturamentoCentavos: p.faturamentoCentavos,
          custoCentavos: temCusto ? p.custoCentavos : null,
          lucroCentavos,
          margemPercentual:
            lucroCentavos !== null && p.faturamentoCentavos > 0
              ? Math.round((lucroCentavos / p.faturamentoCentavos) * 1000) / 10
              : null,
        };
      })
      .sort((a, b) => b.faturamentoCentavos - a.faturamentoCentavos);

    const maisPedido =
      [...produtos].sort((a, b) => b.quantidade - a.quantidade || b.faturamentoCentavos - a.faturamentoCentavos)[0] ??
      null;
    const maisRentavel =
      produtos.filter((p) => p.lucroCentavos !== null).sort((a, b) => b.lucroCentavos! - a.lucroCentavos!)[0] ?? null;

    const grupo = <K extends string>(chave: (p: (typeof vendas)[number]) => K | null) => {
      const r = {} as Record<K, { pedidos: number; faturamentoCentavos: number }>;
      for (const p of vendas) {
        const k = chave(p);
        if (k === null) continue;
        r[k] ??= { pedidos: 0, faturamentoCentavos: 0 };
        r[k].pedidos += 1;
        r[k].faturamentoCentavos += p.totalCentavos;
      }
      return r;
    };

    // ---- Comissão dos garçons (pedidos de mesa) ----
    const daMesa = vendas.filter((p) => p.modo === 'mesa');
    const idsGarcons = [...new Set(daMesa.map((p) => p.garcomId).filter((id): id is string => !!id))];
    const nomes = idsGarcons.length
      ? await this.db
          .select({ id: funcionarios.id, nome: funcionarios.nome })
          .from(funcionarios)
          .where(and(inArray(funcionarios.id, idsGarcons), eq(funcionarios.ativo, true)))
      : [];
    // Profissional removido não aparece mais nos relatórios (desabilitado continua aparecendo).
    const garcons = nomes
      .map(({ id }) => {
        const dele = daMesa.filter((p) => p.garcomId === id);
        return {
          garcomId: id,
          nome: nomes.find((n) => n.id === id)!.nome,
          pedidos: dele.length,
          vendasCentavos: soma(dele, (p) => p.subtotalCentavos),
          // A comissão de cada pedido usa a porcentagem do garçom quando ele foi atribuído.
          comissaoCentavos: soma(dele, (p) => Math.round((p.subtotalCentavos * (p.comissaoPontosBase ?? 0)) / 10000)),
        };
      })
      .sort((a, b) => b.comissaoCentavos - a.comissaoCentavos || b.vendasCentavos - a.vendasCentavos);
    const semGarcom = daMesa.filter((p) => !p.garcomId);

    // ---- Por mesa (faturamento de cada mesa no período) ----
    const idsContas = [...new Set(daMesa.map((p) => p.contaMesaId).filter((id): id is string => !!id))];
    const contas = idsContas.length
      ? await this.db
          .select({ contaId: contasMesa.id, mesaId: mesas.id, numero: mesas.numero })
          .from(contasMesa)
          .innerJoin(mesas, eq(mesas.id, contasMesa.mesaId))
          .where(inArray(contasMesa.id, idsContas))
      : [];
    const mesaDaConta = new Map(contas.map((c) => [c.contaId, c]));
    const porMesaMapa = new Map<
      string,
      { mesaId: string | null; numero: string | null; pedidos: number; faturamentoCentavos: number }
    >();
    for (const p of daMesa) {
      const m = p.contaMesaId ? mesaDaConta.get(p.contaMesaId) : undefined;
      const chave = m?.mesaId ?? 'sem_mesa';
      const atual = porMesaMapa.get(chave) ?? {
        mesaId: m?.mesaId ?? null,
        numero: m?.numero ?? null,
        pedidos: 0,
        faturamentoCentavos: 0,
      };
      atual.pedidos += 1;
      atual.faturamentoCentavos += p.totalCentavos;
      porMesaMapa.set(chave, atual);
    }
    const porMesa = [...porMesaMapa.values()].sort(
      (a, b) =>
        b.faturamentoCentavos - a.faturamentoCentavos ||
        (a.numero ?? '').localeCompare(b.numero ?? '', 'pt-BR', { numeric: true }),
    );
    const [loja] = await this.db
      .select({ comissaoGarcons: restaurantes.comissaoGarcons })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId));

    // ---- Resultado (lucro líquido) ----
    // As despesas são do restaurante todo: o resultado só sai com todos os tipos de pedido.
    const comissoesCentavos = loja?.comissaoGarcons ? soma(garcons, (g) => g.comissaoCentavos) : 0;
    let resultado = null;
    if (modo === 'todos') {
      const gastos = await this.despesas.noPeriodo(restauranteId, de, ate);
      const lucroBrutoCentavos = faturamentoCentavos - custoCentavos - comissoesCentavos;
      const lucroLiquidoCentavos = lucroBrutoCentavos - gastos.totalCentavos;
      resultado = {
        faturamentoCentavos,
        custoProdutosCentavos: custoCentavos,
        comissoesCentavos,
        lucroBrutoCentavos,
        despesasCentavos: gastos.totalCentavos,
        despesasPorCategoria: gastos.porCategoria,
        /** Cada despesa fixa numa linha (pela descrição) e as avulsas somadas por categoria. */
        despesasDetalhadas: gastos.detalhadas,
        despesasCadastradas: gastos.cadastradas,
        lucroLiquidoCentavos,
        margemLiquidaPercentual:
          faturamentoCentavos > 0 ? Math.round((lucroLiquidoCentavos / faturamentoCentavos) * 1000) / 10 : null,
        /** Itens vendidos sem custo cadastrado: o lucro fica maior do que o real. */
        itensSemCusto: soma(
          linhas.filter((l) => l.custoUnitarioCentavos === null),
          (l) => l.quantidade,
        ),
      };
    }

    return {
      periodo: { de, ate, modo },
      resultado,
      resumo: {
        faturamentoCentavos,
        produtosCentavos,
        taxasEntregaCentavos,
        pedidos: vendas.length,
        ticketMedioCentavos: vendas.length ? Math.round(faturamentoCentavos / vendas.length) : 0,
        itensVendidos: soma(linhas, (l) => l.quantidade),
        cancelados,
        /** Lucro só dos itens que têm custo cadastrado. */
        custoCentavos,
        lucroCentavos: faturamentoComCusto - custoCentavos,
        faturamentoComCustoCentavos: faturamentoComCusto,
        itensSemCusto: soma(
          linhas.filter((l) => l.custoUnitarioCentavos === null),
          (l) => l.quantidade,
        ),
        maisPedido: maisPedido && { nome: maisPedido.nome, quantidade: maisPedido.quantidade },
        maisRentavel: maisRentavel && { nome: maisRentavel.nome, lucroCentavos: maisRentavel.lucroCentavos },
      },
      porDia: [...porDiaMapa.entries()].map(([dia, v]) => ({ dia, ...v })),
      porHora,
      produtos,
      porModo: grupo((p) => p.modo),
      /** Faturamento de cada mesa (só pedidos de mesa), do maior para o menor. */
      porMesa,
      // Na mesa e no balcão, o pagamento é no caixa ou na maquininha: fica como "no local".
      porPagamento: grupo((p) => (pagaNoLocal(p.modo) ? 'no_local' : (p.formaPagamento ?? null))),
      // Só para quem trabalha com comissão dos garçons.
      comissoes: loja?.comissaoGarcons
        ? {
            garcons,
            totalCentavos: soma(garcons, (g) => g.comissaoCentavos),
            semGarcom: { pedidos: semGarcom.length, vendasCentavos: soma(semGarcom, (p) => p.subtotalCentavos) },
          }
        : null,
    };
  }

  /**
   * Comissões de um garçom no período: cada pedido de mesa dele, com o valor vendido,
   * a porcentagem gravada no pedido e a comissão, e o total a receber.
   */
  async comissoesDoGarcom(restauranteId: string, garcomId: string, filtro: FiltroMetricas, agora = new Date()) {
    const { de, ate, inicio, fim } = lerPeriodo({ de: filtro.de, ate: filtro.ate }, agora);
    const [loja] = await this.db
      .select({ comissaoGarcons: restaurantes.comissaoGarcons })
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId));
    const [garcom] = await this.db
      .select({ nome: funcionarios.nome, comissaoPontosBase: funcionarios.comissaoPontosBase })
      .from(funcionarios)
      .where(and(eq(funcionarios.id, garcomId), eq(funcionarios.restauranteId, restauranteId)));
    const ativa = !!loja?.comissaoGarcons;
    const lista = ativa
      ? await this.db
          .select({
            id: pedidos.id,
            criadoEm: pedidos.criadoEm,
            subtotalCentavos: pedidos.subtotalCentavos,
            comissaoPontosBase: pedidos.comissaoPontosBase,
            mesa: mesas.numero,
          })
          .from(pedidos)
          .leftJoin(contasMesa, eq(contasMesa.id, pedidos.contaMesaId))
          .leftJoin(mesas, eq(mesas.id, contasMesa.mesaId))
          .where(
            and(
              eq(pedidos.restauranteId, restauranteId),
              eq(pedidos.garcomId, garcomId),
              eq(pedidos.modo, 'mesa'),
              inArray(pedidos.status, [...VENDAS]),
              gte(pedidos.criadoEm, inicio),
              lt(pedidos.criadoEm, fim),
            ),
          )
          .orderBy(desc(pedidos.criadoEm))
      : [];
    const itens = lista.map((p) => ({
      pedidoId: p.id,
      numero: p.id.slice(0, 4).toUpperCase(),
      criadoEm: p.criadoEm.toISOString(),
      mesa: p.mesa ?? null,
      vendasCentavos: p.subtotalCentavos,
      percentual: (p.comissaoPontosBase ?? 0) / 100,
      // Mesma conta dos relatórios financeiros: a porcentagem de quando o pedido foi feito.
      comissaoCentavos: Math.round((p.subtotalCentavos * (p.comissaoPontosBase ?? 0)) / 10000),
    }));
    return {
      periodo: { de, ate },
      /** O restaurante trabalha com comissão dos garçons. */
      ativa,
      nome: garcom?.nome ?? null,
      /** Porcentagem atual do garçom (os pedidos guardam a de quando foram feitos). */
      percentualAtual: garcom?.comissaoPontosBase != null ? garcom.comissaoPontosBase / 100 : null,
      resumo: {
        pedidos: itens.length,
        vendasCentavos: soma(itens, (i) => i.vendasCentavos),
        totalCentavos: soma(itens, (i) => i.comissaoCentavos),
      },
      /** Do mais recente para o mais antigo. */
      comissoes: itens,
    };
  }

  /**
   * Avaliações dos clientes no período (pela data em que avaliaram): nota média,
   * quantas notas de cada valor (0 a 10), NPS, média por dia, por tipo de pedido e as últimas avaliações.
   */
  async avaliacoes(restauranteId: string, filtro: FiltroMetricas, agora = new Date()) {
    const { de, ate, inicio, fim, dias, modo } = lerPeriodo(filtro, agora);
    const condicoes = [
      eq(pedidos.restauranteId, restauranteId),
      isNotNull(pedidos.avaliacaoNota),
      gte(pedidos.avaliadoEm, inicio),
      lt(pedidos.avaliadoEm, fim),
    ];
    if (modo !== 'todos') condicoes.push(eq(pedidos.modo, modo));
    const lista = await this.db
      .select({
        id: pedidos.id,
        modo: pedidos.modo,
        nota: pedidos.avaliacaoNota,
        observacao: pedidos.avaliacaoObservacao,
        avaliadoEm: pedidos.avaliadoEm,
        nomeCliente: pedidos.nomeCliente,
        nomeUsuario: usuarios.nome,
        totalCentavos: pedidos.totalCentavos,
      })
      .from(pedidos)
      .leftJoin(usuarios, eq(usuarios.id, pedidos.clienteId))
      .where(and(...condicoes))
      .orderBy(desc(pedidos.avaliadoEm));

    const notas = lista.map((a) => a.nota!);
    const media = (ns: number[]) => (ns.length ? Math.round((soma(ns, (n) => n) / ns.length) * 10) / 10 : null);
    const promotores = notas.filter((n) => n >= 9).length;
    const neutros = notas.filter((n) => n >= 7 && n <= 8).length;
    const detratores = notas.filter((n) => n <= 6).length;

    const porDiaMapa = new Map<string, number[]>();
    for (let i = 0; i < dias; i++) porDiaMapa.set(diaLocal(new Date(inicio.getTime() + i * DIA_MS)), []);
    for (const a of lista) porDiaMapa.get(diaLocal(a.avaliadoEm!))?.push(a.nota!);

    const porModo: Partial<Record<ModoPedido, { avaliacoes: number; media: number | null }>> = {};
    for (const m of ['delivery', 'retirada', 'mesa', 'balcao'] as const) {
      const dele = lista.filter((a) => a.modo === m).map((a) => a.nota!);
      if (dele.length) porModo[m] = { avaliacoes: dele.length, media: media(dele) };
    }

    return {
      periodo: { de, ate, modo },
      resumo: {
        avaliacoes: notas.length,
        media: media(notas),
        /** Notas 9 e 10. */
        promotores,
        /** Notas 7 e 8. */
        neutros,
        /** Notas de 0 a 6. */
        detratores,
        /** % de promotores − % de detratores, de −100 a 100. */
        nps: notas.length ? Math.round(((promotores - detratores) / notas.length) * 100) : null,
        comComentario: lista.filter((a) => a.observacao).length,
      },
      /** Quantas avaliações com cada nota, de 0 a 10. */
      distribuicao: Array.from({ length: 11 }, (_, nota) => ({
        nota,
        quantidade: notas.filter((n) => n === nota).length,
      })),
      porDia: [...porDiaMapa.entries()].map(([dia, ns]) => ({ dia, avaliacoes: ns.length, media: media(ns) })),
      porModo,
      /** As 50 mais recentes. */
      ultimas: lista.slice(0, 50).map((a) => ({
        pedidoId: a.id,
        numero: a.id.slice(0, 4).toUpperCase(),
        modo: a.modo,
        nota: a.nota!,
        observacao: a.observacao,
        cliente: a.nomeUsuario ?? a.nomeCliente ?? null,
        totalCentavos: a.totalCentavos,
        avaliadoEm: a.avaliadoEm!.toISOString(),
      })),
    };
  }

  /** Cancelados e recusados, sem contar o delivery que o cliente desistiu antes de pagar. */
  private async contarCancelados(lista: (typeof pedidos.$inferSelect)[]) {
    const delivery = lista.filter((p) => !pagaNoLocal(p.modo)).map((p) => p.id);
    const pagos = delivery.length
      ? new Set(
          (
            await this.db
              .select({ id: historicoStatusPedido.pedidoId })
              .from(historicoStatusPedido)
              .where(and(inArray(historicoStatusPedido.pedidoId, delivery), eq(historicoStatusPedido.para, 'pago')))
          ).map((h) => h.id),
        )
      : new Set<string>();
    return lista.filter((p) => pagaNoLocal(p.modo) || pagos.has(p.id)).length;
  }
}

function soma<T>(lista: T[], valor: (t: T) => number): number {
  return lista.reduce((t, x) => t + valor(x), 0);
}
