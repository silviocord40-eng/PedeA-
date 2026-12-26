import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AREAS,
  type Area,
  areasDoProfissional,
  calcularTaxaEntrega,
  type Cargo,
  type CodigosFiscais,
  distanciaMetros,
  ESTOQUE_MAXIMO,
  formatarDistancia,
  lojaPodeVender,
  type Ponto,
  type RegraTaxaEntrega,
} from '@pedeai/shared';
import { and, asc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import {
  adicionais,
  assinaturas,
  categorias,
  contasFiscais,
  funcionarios,
  gruposAdicionais,
  itensCardapio,
  restaurantes,
} from '../db/schema.js';
import { formasDaLoja } from '../pagamentos/formas-da-loja.js';
import { GatewayPagamento } from '../pagamentos/gateway.js';

export type Categoria = typeof categorias.$inferSelect;
export type Item = typeof itensCardapio.$inferSelect;

export interface DadosItem extends Partial<CodigosFiscais> {
  nome?: string;
  descricao?: string | null;
  precoCentavos?: number;
  custoCentavos?: number | null;
  categoriaId?: string | null;
  fotoUrl?: string | null;
  tempoPreparoMin?: number | null;
  /** A cada N unidades compradas, 1 grátis; null = fora do programa de fidelidade. */
  fidelidadeMeta?: number | null;
  /** Unidades em estoque; null = sem controle. */
  estoque?: number | null;
  estoqueMinimo?: number | null;
  disponivel?: boolean;
  ordem?: number;
}

export interface DadosGrupo {
  nome: string;
  minimo: number;
  maximo: number;
  opcoes: { nome: string; precoCentavos: number }[];
}

@Injectable()
export class CardapioService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly gateway: GatewayPagamento,
  ) {}

  /** Id do restaurante do dono, ou 404 se ele ainda não cadastrou. */
  /**
   * Restaurante de quem está logado: o dono, ou um profissional com acesso ao painel.
   * Sem áreas, só o dono passa; com áreas, o profissional precisa ter acesso a pelo menos uma delas.
   */
  async restauranteDoDono(
    usuarioId: string,
    ...areas: Area[]
  ): Promise<string> {
    const acesso = await this.acesso(usuarioId);
    if (!acesso)
      throw new NotFoundException(
        'Cadastre seu restaurante antes de montar o cardápio.',
      );
    if (acesso.dono) return acesso.restauranteId;
    if (areas.length === 0)
      throw new ForbiddenException('Só o dono do restaurante pode fazer isso.');
    if (!areas.some((a) => acesso.areas.includes(a))) {
      throw new ForbiddenException(
        'Sua função não tem acesso a esta parte do painel. Fale com o dono do restaurante.',
      );
    }
    return acesso.restauranteId;
  }

  /** De qual restaurante é o usuário, se é o dono e, sendo profissional, o que a função dele pode acessar. */
  async acesso(
    usuarioId: string,
  ): Promise<{
    restauranteId: string;
    dono: boolean;
    /** Cadastro do profissional na equipe (null para o dono). */
    funcionarioId: string | null;
    cargo: Cargo | null;
    nome: string | null;
    areas: Area[];
  } | null> {
    const [dono] = await this.db
      .select({ id: restaurantes.id })
      .from(restaurantes)
      .where(eq(restaurantes.donoId, usuarioId))
      .limit(1);
    if (dono)
      return {
        restauranteId: dono.id,
        dono: true,
        funcionarioId: null,
        cargo: null,
        nome: null,
        areas: [...AREAS],
      };
    const [f] = await this.db
      .select({
        id: funcionarios.id,
        restauranteId: funcionarios.restauranteId,
        cargo: funcionarios.cargo,
        funcaoId: funcionarios.funcaoId,
        areas: funcionarios.areas,
        nome: funcionarios.nome,
        habilitado: funcionarios.habilitado,
        permissoes: restaurantes.permissoesCargos,
        funcoes: restaurantes.funcoes,
      })
      .from(funcionarios)
      .innerJoin(restaurantes, eq(restaurantes.id, funcionarios.restauranteId))
      .where(
        and(
          eq(funcionarios.usuarioId, usuarioId),
          eq(funcionarios.ativo, true),
        ),
      )
      .limit(1);
    if (!f) return null;
    if (!f.habilitado) {
      throw new ForbiddenException(
        'Seu acesso ao painel está desabilitado. Fale com o dono do restaurante.',
      );
    }
    const cargo = f.cargo as Cargo;
    return {
      restauranteId: f.restauranteId,
      dono: false,
      funcionarioId: f.id,
      cargo,
      nome: f.nome,
      areas: areasDoProfissional(cargo, f.funcaoId, f.permissoes, f.funcoes, f.areas),
    };
  }

  // ---------- Categorias ----------

  async criarCategoria(
    restauranteId: string,
    nome: string,
    ordem?: number,
  ): Promise<Categoria> {
    const [c] = await this.db
      .insert(categorias)
      .values({
        restauranteId,
        nome,
        ordem: ordem ?? (await this.proximaOrdemCategoria(restauranteId)),
      })
      .returning();
    return c;
  }

  async editarCategoria(
    restauranteId: string,
    id: string,
    dados: { nome?: string; ordem?: number; ativa?: boolean },
  ) {
    await this.categoriaDoRestaurante(restauranteId, id);
    const [c] = await this.db
      .update(categorias)
      .set(dados)
      .where(eq(categorias.id, id))
      .returning();
    return c;
  }

  /** Apaga a categoria; os itens dela ficam sem categoria. */
  async apagarCategoria(restauranteId: string, id: string): Promise<void> {
    await this.categoriaDoRestaurante(restauranteId, id);
    await this.db.delete(categorias).where(eq(categorias.id, id));
  }

  // ---------- Itens ----------

  async criarItem(
    restauranteId: string,
    dados: DadosItem & { nome: string; precoCentavos: number },
  ): Promise<Item> {
    if (dados.categoriaId)
      await this.categoriaDoRestaurante(restauranteId, dados.categoriaId);
    const [item] = await this.db
      .insert(itensCardapio)
      .values({
        restauranteId,
        nome: dados.nome,
        descricao: dados.descricao ?? null,
        precoCentavos: dados.precoCentavos,
        custoCentavos: dados.custoCentavos ?? null,
        categoriaId: dados.categoriaId ?? null,
        fotoUrl: dados.fotoUrl ?? null,
        tempoPreparoMin: dados.tempoPreparoMin ?? null,
        fidelidadeMeta: dados.fidelidadeMeta ?? null,
        estoque: dados.estoque ?? null,
        estoqueMinimo: dados.estoqueMinimo ?? null,
        ncm: dados.ncm ?? null,
        cfop: dados.cfop ?? null,
        csosn: dados.csosn ?? null,
        cest: dados.cest ?? null,
        origem: dados.origem ?? null,
        disponivel: dados.disponivel ?? true,
        ordem: dados.ordem ?? 0,
      })
      .returning();
    return item;
  }

  async editarItem(
    restauranteId: string,
    id: string,
    dados: DadosItem,
  ): Promise<Item> {
    await this.itemDoRestaurante(restauranteId, id);
    if (dados.categoriaId)
      await this.categoriaDoRestaurante(restauranteId, dados.categoriaId);
    if (Object.keys(dados).length === 0)
      throw new BadRequestException('Nada para alterar.');
    const [item] = await this.db
      .update(itensCardapio)
      .set(dados)
      .where(eq(itensCardapio.id, id))
      .returning();
    return item;
  }

  /**
   * Chegou mercadoria: soma as unidades ao estoque de agora. Somar no banco (em vez de gravar o total) não perde
   * o que foi vendido enquanto a pessoa digitava.
   */
  async reporEstoque(restauranteId: string, id: string, quantidade: number): Promise<Item> {
    const atual = await this.itemDoRestaurante(restauranteId, id);
    if (atual.estoque === null)
      throw new ConflictException('Este produto não tem controle de estoque. Informe o estoque no cadastro dele.');
    if (atual.estoque + quantidade > ESTOQUE_MAXIMO)
      throw new BadRequestException('Quantidade grande demais.');
    const [item] = await this.db
      .update(itensCardapio)
      .set({ estoque: sql`${itensCardapio.estoque} + ${quantidade}` })
      .where(eq(itensCardapio.id, id))
      .returning();
    return item;
  }

  async apagarItem(restauranteId: string, id: string): Promise<void> {
    await this.itemDoRestaurante(restauranteId, id);
    await this.db.delete(itensCardapio).where(eq(itensCardapio.id, id));
  }

  // ---------- Adicionais ----------

  validarGrupo(grupo: DadosGrupo): void {
    if (grupo.opcoes.length === 0)
      throw new BadRequestException('O grupo precisa de pelo menos uma opção.');
    if (grupo.maximo < 1)
      throw new BadRequestException(
        'O máximo de escolhas deve ser pelo menos 1.',
      );
    if (grupo.minimo > grupo.maximo)
      throw new BadRequestException(
        'O mínimo não pode ser maior que o máximo.',
      );
    if (grupo.minimo > grupo.opcoes.length) {
      throw new BadRequestException(
        'O mínimo não pode ser maior que o número de opções.',
      );
    }
  }

  async criarGrupo(restauranteId: string, itemId: string, grupo: DadosGrupo) {
    await this.itemDoRestaurante(restauranteId, itemId);
    this.validarGrupo(grupo);
    return this.db.transaction(async (tx) => {
      const [g] = await tx
        .insert(gruposAdicionais)
        .values({
          itemId,
          nome: grupo.nome,
          minimo: grupo.minimo,
          maximo: grupo.maximo,
        })
        .returning();
      const opcoes = await tx
        .insert(adicionais)
        .values(
          grupo.opcoes.map((o) => ({
            grupoId: g.id,
            nome: o.nome,
            precoCentavos: o.precoCentavos,
          })),
        )
        .returning();
      return { ...g, adicionais: opcoes };
    });
  }

  /** Substitui o grupo inteiro (nome, limites e opções). */
  async substituirGrupo(
    restauranteId: string,
    grupoId: string,
    grupo: DadosGrupo,
  ) {
    await this.grupoDoRestaurante(restauranteId, grupoId);
    this.validarGrupo(grupo);
    return this.db.transaction(async (tx) => {
      const [g] = await tx
        .update(gruposAdicionais)
        .set({ nome: grupo.nome, minimo: grupo.minimo, maximo: grupo.maximo })
        .where(eq(gruposAdicionais.id, grupoId))
        .returning();
      await tx.delete(adicionais).where(eq(adicionais.grupoId, grupoId));
      const opcoes = await tx
        .insert(adicionais)
        .values(
          grupo.opcoes.map((o) => ({
            grupoId,
            nome: o.nome,
            precoCentavos: o.precoCentavos,
          })),
        )
        .returning();
      return { ...g, adicionais: opcoes };
    });
  }

  async apagarGrupo(restauranteId: string, grupoId: string): Promise<void> {
    await this.grupoDoRestaurante(restauranteId, grupoId);
    await this.db
      .delete(gruposAdicionais)
      .where(eq(gruposAdicionais.id, grupoId));
  }

  // ---------- Leitura ----------

  /** Cardápio completo, organizado por categoria. `soDisponiveis` esconde itens pausados, sem estoque e de categorias desativadas. */
  async montar(restauranteId: string, soDisponiveis = false) {
    const cats = await this.db
      .select()
      .from(categorias)
      .where(eq(categorias.restauranteId, restauranteId))
      .orderBy(asc(categorias.ordem), asc(categorias.nome));
    const itens = await this.db
      .select()
      .from(itensCardapio)
      .where(
        soDisponiveis
          ? and(
              eq(itensCardapio.restauranteId, restauranteId),
              eq(itensCardapio.disponivel, true),
              or(isNull(itensCardapio.estoque), gt(itensCardapio.estoque, 0)),
            )
          : eq(itensCardapio.restauranteId, restauranteId),
      )
      .orderBy(asc(itensCardapio.ordem), asc(itensCardapio.nome));

    const grupos = itens.length
      ? await this.db
          .select()
          .from(gruposAdicionais)
          .where(
            inArray(
              gruposAdicionais.itemId,
              itens.map((i) => i.id),
            ),
          )
          .orderBy(asc(gruposAdicionais.nome))
      : [];
    const opcoes = grupos.length
      ? await this.db
          .select()
          .from(adicionais)
          .where(
            inArray(
              adicionais.grupoId,
              grupos.map((g) => g.id),
            ),
          )
          .orderBy(asc(adicionais.precoCentavos), asc(adicionais.nome))
      : [];

    const comAdicionais = itens.map((item) => ({
      ...item,
      grupos: grupos
        .filter((g) => g.itemId === item.id)
        .map((g) => ({
          ...g,
          adicionais: opcoes.filter((o) => o.grupoId === g.id),
        })),
    }));

    const porCategoria = cats.map((c) => ({
      ...c,
      itens: comAdicionais.filter((i) => i.categoriaId === c.id),
    }));
    const semCategoria = comAdicionais.filter((i) => !i.categoriaId);
    return {
      // Para o cliente, categoria desativada some com todos os itens dela.
      categorias: soDisponiveis
        ? porCategoria.filter((c) => c.ativa && c.itens.length > 0)
        : porCategoria,
      semCategoria,
    };
  }

  /** Loja que pode aparecer para o cliente: aprovada e com assinatura em dia. */
  async lojaVisivel(restauranteId: string) {
    if (!idValido(restauranteId))
      throw new NotFoundException('Restaurante não encontrado.');
    const [loja] = await this.db
      .select()
      .from(restaurantes)
      .where(eq(restaurantes.id, restauranteId))
      .limit(1);
    if (!loja || loja.situacao !== 'aprovado')
      throw new NotFoundException('Restaurante não encontrado.');

    const [assinatura] = await this.db
      .select()
      .from(assinaturas)
      .where(eq(assinaturas.restauranteId, restauranteId))
      .limit(1);
    if (!assinatura || !lojaPodeVender(assinatura, new Date())) {
      throw new ForbiddenException(
        'Este restaurante está temporariamente indisponível no PedeAí.',
      );
    }
    return loja;
  }

  /** Lojas que aparecem para o cliente, abertas primeiro. */
  async lojasVisiveis() {
    const linhas = await this.db
      .select({ loja: restaurantes, assinatura: assinaturas })
      .from(restaurantes)
      .innerJoin(assinaturas, eq(assinaturas.restauranteId, restaurantes.id))
      .where(eq(restaurantes.situacao, 'aprovado'))
      .orderBy(asc(restaurantes.nome));
    const agora = new Date();
    return linhas
      .filter((l) => lojaPodeVender(l.assinatura, agora))
      .map(({ loja }) => this.resumoLoja(loja))
      .sort((a, b) => Number(b.aberto) - Number(a.aberto));
  }

  resumoLoja(loja: typeof restaurantes.$inferSelect) {
    const formas = formasDaLoja(loja, this.gateway);
    return {
      id: loja.id,
      nome: loja.nome,
      endereco: loja.enderecoTexto,
      cidade: loja.cidade,
      uf: loja.uf,
      logoUrl: loja.logoUrl,
      fotoUrl: loja.fotoUrl,
      descricao: loja.descricao,
      /** Botão fixo de WhatsApp da página da loja; null = usa o da equipe do PedeAí. */
      whatsapp: loja.whatsapp,
      /** Botão "Falar com o restaurante": o WhatsApp da loja ou, sem ele, o celular do cadastro. */
      contatoWhatsapp: loja.whatsapp ?? loja.telefone,
      horarios: loja.horarios,
      slug: loja.slug,
      aceitaRetirada: loja.aceitaRetirada,
      /** false = a loja não atende nas mesas: o QR Code da mesa não recebe pedidos. */
      atendeMesas: loja.atendeMesas,
      /** Mesas: "digital" = o cliente pede pelo QR Code; "manual" = o garçom anota e lança o pedido. */
      cardapioMesa: loja.cardapioMesa,
      tempoEntrega: { min: loja.tempoEntregaMin, max: loja.tempoEntregaMax },
      tempoRetirada: { min: loja.tempoRetiradaMin, max: loja.tempoRetiradaMax },
      aberto: loja.aberto,
      aceitaDelivery: loja.aceitaDelivery,
      taxaEntregaCentavos: loja.taxaEntregaCentavos,
      /** Cobrança por distância: a taxa acima é a base, que cobre `inclusaMetros`. null = taxa fixa. */
      taxaPorDistancia:
        loja.taxaPorKmCentavos !== null
          ? {
              porKmCentavos: loja.taxaPorKmCentavos,
              inclusaMetros: loja.distanciaInclusaMetros,
            }
          : null,
      raioEntregaMetros: loja.latitude !== null ? loja.raioEntregaMetros : null,
      entregaGratisAcimaCentavos: loja.entregaGratisAcimaCentavos,
      /** Pix e cartão pelo app: só para lojas com conta de recebimento (o dinheiro vai direto para elas). */
      pagamentoOnline: formas.online,
      /** A loja aceita pagar na entrega ou na retirada. */
      pagamentoNaEntrega: formas.naEntrega,
      /** Pelo app, o cliente escolhe Pix ou cartão na página de pagamento, e não no carrinho. */
      formaNaPagina: this.gateway.formaNaPagina,
    };
  }

  /**
   * Taxa de entrega até um ponto. A distância é medida em linha reta da loja até o ponto, e só conta quando a loja
   * marcou o seu endereço no mapa. Sem ponto, só a taxa fixa funciona.
   */
  taxaEntrega(
    loja: typeof restaurantes.$inferSelect,
    ponto: Ponto | null,
  ): { taxaEntregaCentavos: number; distanciaMetros: number | null } {
    const regra: RegraTaxaEntrega = {
      taxaBaseCentavos: loja.taxaEntregaCentavos,
      porKmCentavos: loja.taxaPorKmCentavos,
      inclusoMetros: loja.distanciaInclusaMetros,
      raioMetros: loja.raioEntregaMetros,
    };
    const daLoja =
      loja.latitude !== null && loja.longitude !== null
        ? { latitude: loja.latitude, longitude: loja.longitude }
        : null;
    if (!daLoja || !ponto) {
      if (daLoja && regra.porKmCentavos !== null) {
        throw new BadRequestException(
          'Este restaurante cobra a entrega pela distância: escolha o endereço na lista ou use sua localização.',
        );
      }
      return {
        taxaEntregaCentavos: regra.taxaBaseCentavos,
        distanciaMetros: null,
      };
    }
    const distancia = distanciaMetros(daLoja, ponto);
    const taxa = calcularTaxaEntrega(regra, distancia);
    if (taxa.foraDoRaio) {
      throw new ConflictException(
        `Este endereço fica a ${formatarDistancia(distancia)} do restaurante, ` +
          `que entrega até ${formatarDistancia(taxa.raioMetros)}.`,
      );
    }
    return {
      taxaEntregaCentavos: taxa.taxaCentavos,
      distanciaMetros: regra.porKmCentavos !== null ? distancia : null,
    };
  }

  /** Quanto o cliente vai pagar de entrega neste ponto, antes de fechar o pedido. */
  async cotarEntrega(restauranteId: string, ponto: Ponto) {
    const loja = await this.lojaVisivel(restauranteId);
    return this.taxaEntrega(loja, ponto);
  }

  /** Cardápio aberto pelo link do restaurante (/r/<slug>). */
  async publicoPorLink(slug: string) {
    const [loja] = await this.db
      .select({ id: restaurantes.id })
      .from(restaurantes)
      .where(eq(restaurantes.slug, slug.toLowerCase()))
      .limit(1);
    if (!loja)
      throw new NotFoundException(
        'Restaurante não encontrado. Confira o link.',
      );
    return this.publico(loja.id);
  }

  /** Cardápio que o cliente vê: só lojas aprovadas, com assinatura em dia, e só itens disponíveis. */
  async publico(restauranteId: string) {
    const loja = await this.lojaVisivel(restauranteId);
    const { categorias: cats, semCategoria } = await this.montar(
      restauranteId,
      true,
    );
    // O custo, o estoque e os códigos de imposto do item são só da loja: nunca vão para o cliente.
    const semCusto = <
      T extends { custoCentavos: number | null; estoque: number | null; estoqueMinimo: number | null } & CodigosFiscais,
    >({
      custoCentavos: _custo,
      estoque: _estoque,
      estoqueMinimo: _minimo,
      ncm: _ncm,
      cfop: _cfop,
      csosn: _csosn,
      cest: _cest,
      origem: _origem,
      ...item
    }: T) => item;
    const [fiscal] = await this.db
      .select({ ativo: contasFiscais.ativo })
      .from(contasFiscais)
      .where(eq(contasFiscais.restauranteId, restauranteId));
    return {
      restaurante: {
        ...this.resumoLoja(loja),
        /** A loja emite nota fiscal: na entrega, o carrinho pede o CPF. */
        emiteNota: !!fiscal?.ativo,
      },
      categorias: cats.map((c) => ({ ...c, itens: c.itens.map(semCusto) })),
      semCategoria: semCategoria.map(semCusto),
    };
  }

  /** Cardápio para imprimir ou baixar em PDF: os itens disponíveis, por categoria (sem categoria vai em "Outros"). */
  async paraImprimir(restauranteId: string) {
    const { restaurante, categorias: cats, semCategoria } =
      await this.publico(restauranteId);
    return {
      restaurante,
      secoes: [
        ...cats.map((c) => ({ nome: c.nome, itens: c.itens })),
        ...(semCategoria.length ? [{ nome: 'Outros', itens: semCategoria }] : []),
      ].filter((s) => s.itens.length > 0),
    };
  }

  // ---------- Posse ----------

  private async proximaOrdemCategoria(restauranteId: string): Promise<number> {
    const cats = await this.db
      .select({ ordem: categorias.ordem })
      .from(categorias)
      .where(eq(categorias.restauranteId, restauranteId));
    return cats.reduce((max, c) => Math.max(max, c.ordem + 1), 0);
  }

  private async categoriaDoRestaurante(
    restauranteId: string,
    id: string,
  ): Promise<Categoria> {
    if (!idValido(id)) throw new NotFoundException('Categoria não encontrada.');
    const [c] = await this.db
      .select()
      .from(categorias)
      .where(
        and(eq(categorias.id, id), eq(categorias.restauranteId, restauranteId)),
      )
      .limit(1);
    if (!c) throw new NotFoundException('Categoria não encontrada.');
    return c;
  }

  private async itemDoRestaurante(
    restauranteId: string,
    id: string,
  ): Promise<Item> {
    if (!idValido(id)) throw new NotFoundException('Item não encontrado.');
    const [i] = await this.db
      .select()
      .from(itensCardapio)
      .where(
        and(
          eq(itensCardapio.id, id),
          eq(itensCardapio.restauranteId, restauranteId),
        ),
      )
      .limit(1);
    if (!i) throw new NotFoundException('Item não encontrado.');
    return i;
  }

  private async grupoDoRestaurante(
    restauranteId: string,
    grupoId: string,
  ): Promise<void> {
    if (!idValido(grupoId))
      throw new NotFoundException('Grupo de adicionais não encontrado.');
    const [g] = await this.db
      .select({ id: gruposAdicionais.id })
      .from(gruposAdicionais)
      .innerJoin(itensCardapio, eq(itensCardapio.id, gruposAdicionais.itemId))
      .where(
        and(
          eq(gruposAdicionais.id, grupoId),
          eq(itensCardapio.restauranteId, restauranteId),
        ),
      )
      .limit(1);
    if (!g) throw new NotFoundException('Grupo de adicionais não encontrado.');
  }
}
