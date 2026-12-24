import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  fimDoTeste,
  PRECO_PLANO_CENTAVOS,
  type StatusAssinatura,
  statusAssinatura,
} from '@pedeai/shared';
import { and, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { assinaturas, entregadores, pedidos, restaurantes, usuarios } from '../db/schema.js';

const VENDAS = ['pago', 'recebido', 'aceito', 'em_preparo', 'pronto', 'em_rota', 'entregue', 'servido'] as const;
const DIA_MS = 24 * 60 * 60 * 1000;
const FUSO_MS = 3 * 60 * 60 * 1000;

export type StatusAdmin = StatusAssinatura | 'aguardando_aprovacao';

export interface FiltroAdmin {
  uf?: string;
  cidade?: string;
  /** Período dos números de pedidos e faturamento, em dias (padrão 30). */
  dias?: number;
}

type Assinatura = typeof assinaturas.$inferSelect;

/** Números gerenciais do PedeAí para a equipe (admin). */
@Injectable()
export class AdminService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Restaurantes com a situação da assinatura calculada, já filtrados por estado e cidade. */
  async restaurantesComAssinatura(filtro: FiltroAdmin, agora = new Date()) {
    const linhas = await this.db
      .select({ restaurante: restaurantes, assinatura: assinaturas })
      .from(restaurantes)
      .leftJoin(assinaturas, eq(assinaturas.restauranteId, restaurantes.id));
    return linhas
      .filter(({ restaurante: r }) => !filtro.uf || r.uf === filtro.uf)
      .filter(({ restaurante: r }) => !filtro.cidade || mesmaCidade(r.cidade, filtro.cidade))
      .map(({ restaurante, assinatura }) => ({
        restaurante,
        assinatura,
        status: situacao(assinatura, agora),
      }));
  }

  async listar(filtro: FiltroAdmin & { situacao?: string; status?: string }, agora = new Date()) {
    const lista = await this.restaurantesComAssinatura(filtro, agora);
    return lista
      .filter((l) => !filtro.situacao || l.restaurante.situacao === filtro.situacao)
      .filter((l) => !filtro.status || l.status === filtro.status)
      .sort((a, b) => b.restaurante.criadoEm.getTime() - a.restaurante.criadoEm.getTime())
      .map(({ restaurante: r, assinatura, status }) => ({
        id: r.id,
        nome: r.nome,
        cnpj: r.cnpj,
        telefone: r.telefone,
        enderecoTexto: r.enderecoTexto,
        cidade: r.cidade,
        uf: r.uf,
        situacao: r.situacao,
        aberto: r.aberto,
        criadoEm: r.criadoEm,
        assinatura: {
          status,
          fimDoTeste: assinatura ? fimDoTeste(assinatura.testeIniciadoEm) : null,
          pagoAte: assinatura?.pagoAte ?? null,
        },
      }));
  }

  async painel(filtro: FiltroAdmin, agora = new Date()) {
    const dias = filtro.dias ?? 30;
    if (!Number.isInteger(dias) || dias < 1 || dias > 366) throw new BadRequestException('Período inválido.');
    const lista = await this.restaurantesComAssinatura(filtro, agora);
    const ids = lista.map((l) => l.restaurante.id);

    // ---- Assinaturas ----
    const porStatus: Record<StatusAdmin, number> = { aguardando_aprovacao: 0, teste: 0, ativa: 0, carencia: 0, bloqueada: 0 };
    for (const l of lista) if (l.restaurante.situacao !== 'recusado') porStatus[l.status] += 1;
    // Pagantes = assinatura em dia. Quem está na carência (pagamento atrasado) aparece à parte.
    const pagantes = porStatus.ativa;
    const testesVencendo = lista
      .filter((l) => l.status === 'teste' && l.assinatura)
      .map((l) => ({ id: l.restaurante.id, nome: l.restaurante.nome, cidade: l.restaurante.cidade, uf: l.restaurante.uf, fimDoTeste: fimDoTeste(l.assinatura!.testeIniciadoEm) }))
      .filter((t) => t.fimDoTeste.getTime() - agora.getTime() <= 7 * DIA_MS)
      .sort((a, b) => a.fimDoTeste.getTime() - b.fimDoTeste.getTime());

    // ---- Estado e cidade ----
    const locais = new Map<string, { uf: string; cidade: string; restaurantes: number; assinantes: number; emTeste: number; bloqueados: number }>();
    for (const l of lista) {
      if (l.restaurante.situacao === 'recusado') continue;
      const chave = `${l.restaurante.uf}|${l.restaurante.cidade.toLowerCase()}`;
      const atual = locais.get(chave) ?? { uf: l.restaurante.uf, cidade: l.restaurante.cidade, restaurantes: 0, assinantes: 0, emTeste: 0, bloqueados: 0 };
      atual.restaurantes += 1;
      if (l.status === 'ativa') atual.assinantes += 1;
      if (l.status === 'teste') atual.emTeste += 1;
      if (l.status === 'bloqueada') atual.bloqueados += 1;
      locais.set(chave, atual);
    }

    // ---- Cadastros por mês (últimos 6 meses) ----
    const meses: { mes: string; cadastros: number }[] = [];
    const local = new Date(agora.getTime() - FUSO_MS);
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1));
      meses.push({ mes: d.toISOString().slice(0, 7), cadastros: 0 });
    }
    for (const l of lista) {
      const mes = new Date(l.restaurante.criadoEm.getTime() - FUSO_MS).toISOString().slice(0, 7);
      const m = meses.find((x) => x.mes === mes);
      if (m) m.cadastros += 1;
    }

    // ---- Pedidos e faturamento da plataforma no período ----
    const desde = new Date(agora.getTime() - dias * DIA_MS);
    const vendas = ids.length
      ? await this.db
          .select({ restauranteId: pedidos.restauranteId, clienteId: pedidos.clienteId, totalCentavos: pedidos.totalCentavos, modo: pedidos.modo })
          .from(pedidos)
          .where(and(inArray(pedidos.restauranteId, ids), inArray(pedidos.status, [...VENDAS]), gte(pedidos.criadoEm, desde), lt(pedidos.criadoEm, agora)))
      : [];
    const porRestaurante = new Map<string, { pedidos: number; faturamentoCentavos: number }>();
    for (const v of vendas) {
      const r = porRestaurante.get(v.restauranteId) ?? { pedidos: 0, faturamentoCentavos: 0 };
      r.pedidos += 1;
      r.faturamentoCentavos += v.totalCentavos;
      porRestaurante.set(v.restauranteId, r);
    }
    const nomes = new Map(lista.map((l) => [l.restaurante.id, l.restaurante]));
    const topRestaurantes = [...porRestaurante.entries()]
      .map(([id, v]) => ({ id, nome: nomes.get(id)!.nome, cidade: nomes.get(id)!.cidade, uf: nomes.get(id)!.uf, ...v }))
      .sort((a, b) => b.faturamentoCentavos - a.faturamentoCentavos)
      .slice(0, 10);

    const [clientesCadastrados, entregadoresAtivos] = await Promise.all([
      this.db.select({ id: usuarios.id }).from(usuarios).where(and(eq(usuarios.papel, 'cliente'), isNull(usuarios.excluidoEm))).then((l) => l.length),
      ids.length
        ? this.db
            .select({ id: entregadores.id })
            .from(entregadores)
            .where(and(inArray(entregadores.restauranteId, ids), eq(entregadores.ativo, true)))
            .then((l) => l.length)
        : 0,
    ]);

    return {
      filtro: { uf: filtro.uf ?? null, cidade: filtro.cidade ?? null, dias },
      restaurantes: {
        total: lista.length,
        pendentes: lista.filter((l) => l.restaurante.situacao === 'pendente').length,
        aprovados: lista.filter((l) => l.restaurante.situacao === 'aprovado').length,
        recusados: lista.filter((l) => l.restaurante.situacao === 'recusado').length,
        abertosAgora: lista.filter((l) => l.restaurante.aberto).length,
      },
      assinaturas: {
        porStatus,
        pagantes,
        receitaMensalCentavos: pagantes * PRECO_PLANO_CENTAVOS,
        precoPlanoCentavos: PRECO_PLANO_CENTAVOS,
        testesVencendo,
      },
      porLocal: [...locais.values()].sort((a, b) => b.restaurantes - a.restaurantes || a.cidade.localeCompare(b.cidade)),
      cadastrosPorMes: meses,
      plataforma: {
        pedidos: vendas.length,
        faturamentoCentavos: vendas.reduce((t, v) => t + v.totalCentavos, 0),
        pedidosDelivery: vendas.filter((v) => v.modo === 'delivery').length,
        pedidosMesa: vendas.filter((v) => v.modo === 'mesa').length,
        pedidosBalcao: vendas.filter((v) => v.modo === 'balcao').length,
        clientesQueCompraram: new Set(vendas.map((v) => v.clienteId).filter(Boolean)).size,
        clientesCadastrados,
        entregadoresAtivos,
      },
      topRestaurantes,
      estados: [...new Set(lista.map((l) => l.restaurante.uf))].sort(),
    };
  }
}

function situacao(a: Assinatura | null, agora: Date): StatusAdmin {
  if (!a) return 'aguardando_aprovacao';
  return statusAssinatura({ testeIniciadoEm: a.testeIniciadoEm, pagoAte: a.pagoAte }, agora);
}

function mesmaCidade(a: string, b: string) {
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  return n(a) === n(b);
}
