import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AREAS,
  type Area,
  type FuncaoCriada,
  diasRestantesDeTeste,
  fimDoTeste,
  formatarPreco,
  normalizarCnpj,
  normalizarTelefone,
  type PermissoesCargos,
  permissoesCompletas,
  PRECO_PLANO_CENTAVOS,
  statusAssinatura,
} from '@pedeai/shared';
import { and, asc, desc, eq, inArray, isNull, like, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import type { Usuario } from '../auth/auth.service.js';
import type { Horario } from '../comum/horarios.js';
import { gerarSlug, slugValido } from '../comum/slug.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { assinaturas, contasFiscais, contasMesa, funcionarios, mesas, restaurantes, usuarios } from '../db/schema.js';

export type Restaurante = typeof restaurantes.$inferSelect;

/** Função como chega do app: sem id, é nova. */
export type FuncaoNova = { id?: string; nome: string; areas: Area[] };
type Situacao = Restaurante['situacao'];

export interface DadosCadastro {
  nome: string;
  cnpj: string;
  telefone: string;
  endereco: string;
  cidade?: string;
  uf?: string;
  logoUrl?: string | null;
  fotoUrl?: string | null;
  /** Link escolhido pelo dono (/r/<slug>). Se não vier, é gerado pelo nome. */
  slug?: string;
  descricao?: string | null;
  whatsapp?: string | null;
  horarios?: Horario[];
}

const UFS = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
];

@Injectable()
export class RestaurantesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly cardapio: CardapioService,
  ) {}

  /** Link curto e único a partir do nome: moqueca-da-praia, moqueca-da-praia-2... */
  private async slugLivre(nome: string): Promise<string> {
    const base = gerarSlug(nome);
    const usados = new Set(
      (
        await this.db
          .select({ slug: restaurantes.slug })
          .from(restaurantes)
          .where(or(eq(restaurantes.slug, base), like(restaurantes.slug, `${base}-%`)))
      ).map((r) => r.slug),
    );
    if (!usados.has(base)) return base;
    for (let i = 2; ; i++) if (!usados.has(`${base}-${i}`)) return `${base}-${i}`;
  }

  /** Confere se um link pode ser usado. Devolve uma sugestão quando já está em uso. */
  async linkDisponivel(entrada: string, restauranteId?: string) {
    const slug = gerarSlug(entrada);
    if (!slugValido(slug)) return { slug, disponivel: false, motivo: 'Use de 3 a 40 letras ou números.' };
    const [dono] = await this.db
      .select({ id: restaurantes.id })
      .from(restaurantes)
      .where(eq(restaurantes.slug, slug))
      .limit(1);
    if (!dono || dono.id === restauranteId) return { slug, disponivel: true };
    return { slug, disponivel: false, motivo: 'Este link já está em uso.', sugestao: await this.slugLivre(slug) };
  }

  private async slugEscolhido(entrada: string, restauranteId?: string) {
    const r = await this.linkDisponivel(entrada, restauranteId);
    if (!r.disponivel) {
      if (r.sugestao) throw new ConflictException(`O link ${r.slug} já está em uso. Que tal ${r.sugestao}?`);
      throw new BadRequestException(`Link inválido: ${r.motivo}`);
    }
    return r.slug;
  }

  /** Link de pedidos do restaurante (para WhatsApp e Instagram) e o QR Code dele. */
  async linkDePedidos(donoId: string) {
    const r = await this.doDono(donoId);
    const link = `${this.config.appUrl}/r/${r.slug}`;
    return { link, qrCodePng: await QRCode.toDataURL(link, { width: 512, margin: 2 }) };
  }

  /** O dono cadastra a loja; ela fica pendente até o admin aprovar. */
  async cadastrar(dono: Usuario, dados: DadosCadastro): Promise<Restaurante> {
    const cnpj = normalizarCnpj(dados.cnpj);
    if (!cnpj) throw new BadRequestException('CNPJ inválido.');
    const telefone = normalizarTelefone(dados.telefone);
    if (!telefone) throw new BadRequestException('Informe um celular válido com DDD para o restaurante.');

    const uf = dados.uf?.toUpperCase();
    if (uf && !UFS.includes(uf)) throw new BadRequestException('Estado (UF) inválido.');

    if (dono.papel === 'gestor')
      throw new ForbiddenException('Sua conta é de gestor do PedeAí. Para cadastrar um restaurante, use outro celular.');
    const [existente] = await this.db.select().from(restaurantes).where(eq(restaurantes.donoId, dono.id)).limit(1);
    if (existente) throw new ConflictException('Você já cadastrou um restaurante.');
    const [mesmoCnpj] = await this.db.select().from(restaurantes).where(eq(restaurantes.cnpj, cnpj)).limit(1);
    if (mesmoCnpj) throw new ConflictException('Já existe um restaurante com este CNPJ.');

    const [restaurante] = await this.db
      .insert(restaurantes)
      .values({
        donoId: dono.id,
        nome: dados.nome,
        slug: dados.slug ? await this.slugEscolhido(dados.slug) : await this.slugLivre(dados.nome),
        cnpj,
        telefone,
        enderecoTexto: dados.endereco,
        ...(dados.cidade ? { cidade: dados.cidade } : {}),
        ...(uf ? { uf } : {}),
        logoUrl: dados.logoUrl ?? null,
        fotoUrl: dados.fotoUrl ?? null,
        descricao: dados.descricao ?? null,
        whatsapp: dados.whatsapp ?? null,
        horarios: dados.horarios ?? [],
      })
      .returning();
    if (dono.papel === 'cliente') {
      await this.db.update(usuarios).set({ papel: 'restaurante' }).where(eq(usuarios.id, dono.id));
    }
    return restaurante;
  }

  /**
   * O restaurante de quem está logado (dono ou profissional), com o que essa pessoa pode acessar.
   * Devolve também o id do dono, para os ajustes passarem pelas mesmas regras.
   */
  async doUsuario(usuarioId: string) {
    const acesso = await this.cardapio.acesso(usuarioId);
    if (!acesso) throw new NotFoundException('Você ainda não cadastrou um restaurante.');
    const [r] = await this.db.select().from(restaurantes).where(eq(restaurantes.id, acesso.restauranteId)).limit(1);
    const completo = await this.doDono(r!.donoId);
    const [fiscal] = await this.db
      .select({ ativo: contasFiscais.ativo })
      .from(contasFiscais)
      .where(eq(contasFiscais.restauranteId, r!.id));
    return {
      ...completo,
      /** "Com fiscal": o painel mostra o CPF na nota e os códigos de imposto dos produtos. */
      emiteNota: !!fiscal?.ativo,
      permissoesCargos: permissoesCompletas(r!.permissoesCargos),
      acesso: {
        dono: acesso.dono,
        funcionarioId: acesso.funcionarioId,
        cargo: acesso.cargo, nome: acesso.nome, areas: acesso.areas },
    };
  }

  async doDono(donoId: string) {
    const [restaurante] = await this.db.select().from(restaurantes).where(eq(restaurantes.donoId, donoId)).limit(1);
    if (!restaurante) throw new NotFoundException('Você ainda não cadastrou um restaurante.');
    return { ...restaurante, assinatura: await this.resumoAssinatura(restaurante.id) };
  }

  /** Situação da assinatura para mostrar no painel do restaurante. */
  async resumoAssinatura(restauranteId: string, agora = new Date()) {
    const [assinatura] = await this.db
      .select()
      .from(assinaturas)
      .where(eq(assinaturas.restauranteId, restauranteId))
      .limit(1);
    const precoMensal = formatarPreco(PRECO_PLANO_CENTAVOS);
    if (!assinatura) return { status: 'aguardando_aprovacao' as const, precoMensal };

    const situacao = { testeIniciadoEm: assinatura.testeIniciadoEm, pagoAte: assinatura.pagoAte };
    return {
      status: statusAssinatura(situacao, agora),
      precoMensal,
      fimDoTeste: fimDoTeste(assinatura.testeIniciadoEm),
      diasRestantesDeTeste: diasRestantesDeTeste(assinatura.testeIniciadoEm, agora),
      pagoAte: assinatura.pagoAte,
    };
  }

  /** Dados da loja e ajustes: abrir/fechar, entrega, retirada, tempos, horários, link, logomarca e foto. */
  async ajustar(
    donoId: string,
    dados: {
      aberto?: boolean;
      aceitaDelivery?: boolean;
      taxaEntregaCentavos?: number;
      taxaPorKmCentavos?: number | null;
      distanciaInclusaMetros?: number;
      raioEntregaMetros?: number | null;
      entregaGratisAcimaCentavos?: number | null;
      latitude?: number | null;
      longitude?: number | null;
      logoUrl?: string | null;
      fotoUrl?: string | null;
      comissaoGarcons?: boolean;
      distribuirMesas?: boolean;
      atendeMesas?: boolean;
      atendeBalcao?: boolean;
      cardapioMesa?: 'digital' | 'manual';
      aceitaRetirada?: boolean;
      tempoEntregaMin?: number;
      tempoEntregaMax?: number;
      tempoRetiradaMin?: number;
      tempoRetiradaMax?: number;
      slug?: string;
      nome?: string;
      enderecoTexto?: string;
      descricao?: string | null;
      whatsapp?: string | null;
      horarios?: Horario[];
      permissoesCargos?: PermissoesCargos;
      funcoes?: FuncaoNova[];
    },
  ) {
    const atual = await this.doDono(donoId);
    if (dados.permissoesCargos)
      dados.permissoesCargos = { ...(atual.permissoesCargos ?? {}), ...dados.permissoesCargos };
    if (dados.slug !== undefined) dados.slug = await this.slugEscolhido(dados.slug, atual.id);
    if (Object.keys(dados).length === 0) throw new BadRequestException('Nada para alterar.');
    const tempos = {
      entrega: [dados.tempoEntregaMin ?? atual.tempoEntregaMin, dados.tempoEntregaMax ?? atual.tempoEntregaMax],
      retirada: [dados.tempoRetiradaMin ?? atual.tempoRetiradaMin, dados.tempoRetiradaMax ?? atual.tempoRetiradaMax],
    };
    for (const [qual, [min, max]] of Object.entries(tempos)) {
      if (min! > max!) throw new BadRequestException(`O tempo mínimo de ${qual} deve ser menor que o máximo.`);
      if (max! > 240) throw new BadRequestException(`O tempo de ${qual} deve ser de até 240 minutos.`);
    }
    const semLocal = (dados.latitude === undefined ? atual.latitude : dados.latitude) === null;
    const porKm = dados.taxaPorKmCentavos === undefined ? atual.taxaPorKmCentavos : dados.taxaPorKmCentavos;
    if (semLocal && porKm !== null) {
      throw new BadRequestException('Marque o endereço da loja no mapa para cobrar a entrega por distância.');
    }
    if (dados.aberto && atual.situacao !== 'aprovado') {
      throw new BadRequestException('A loja só pode abrir depois que o cadastro for aprovado.');
    }
    if (dados.atendeMesas && dados.atendeBalcao)
      throw new BadRequestException('Escolha atender nas mesas ou no balcão.');
    // Mesas e balcão não ficam ligados juntos: ligar um desliga o outro.
    if (dados.atendeMesas) dados.atendeBalcao = false;
    if (dados.atendeBalcao) dados.atendeMesas = false;
    if (dados.atendeMesas === false && atual.atendeMesas) await this.conferirMesasFechadas(atual.id);
    const { funcoes: funcoesNovas, ...semFuncoes } = dados;
    const funcoes = funcoesNovas ? await this.conferirFuncoes(atual.id, atual.funcoes, funcoesNovas) : undefined;
    const [r] = await this.db
      .update(restaurantes)
      .set({ ...semFuncoes, ...(funcoes ? { funcoes } : {}) })
      .where(eq(restaurantes.id, atual.id))
      .returning();
    // Função renomeada: o nome novo aparece para quem já tem essa função.
    for (const f of funcoes ?? []) {
      if (atual.funcoes.find((antiga) => antiga.id === f.id)?.nome === f.nome) continue;
      await this.db
        .update(funcionarios)
        .set({ cargoDescricao: f.nome })
        .where(and(eq(funcionarios.restauranteId, atual.id), eq(funcionarios.funcaoId, f.id)));
    }
    return r;
  }

  /** Para parar o atendimento nas mesas, nenhuma mesa pode ter conta aberta: ela sumiria do painel sem ser paga. */
  private async conferirMesasFechadas(restauranteId: string) {
    const abertas = await this.db
      .selectDistinct({ numero: mesas.numero })
      .from(contasMesa)
      .innerJoin(mesas, eq(mesas.id, contasMesa.mesaId))
      .where(and(eq(mesas.restauranteId, restauranteId), isNull(contasMesa.pagaEm)))
      .orderBy(asc(mesas.numero));
    if (abertas.length === 0) return;
    const quais = abertas.map((m) => m.numero).join(', ');
    throw new ConflictException(
      abertas.length === 1
        ? `A mesa ${quais} está com a conta aberta. Feche a conta em Mesas antes de parar o atendimento nas mesas.`
        : `As mesas ${quais} estão com a conta aberta. Feche as contas em Mesas antes de parar o atendimento nas mesas.`,
    );
  }

  /** Dá id às funções novas, não deixa nomes repetidos e não exclui uma função que algum profissional usa. */
  private async conferirFuncoes(restauranteId: string, atuais: FuncaoCriada[], novas: FuncaoNova[]) {
    const nomes = new Set<string>();
    const lista: FuncaoCriada[] = novas.map((f) => {
      const chave = f.nome.toLocaleLowerCase('pt-BR');
      if (nomes.has(chave)) throw new BadRequestException(`Já existe uma função chamada ${f.nome}.`);
      nomes.add(chave);
      if (f.id && !atuais.some((a) => a.id === f.id)) throw new BadRequestException('Função não encontrada.');
      return { id: f.id ?? randomUUID(), nome: f.nome, areas: AREAS.filter((a) => f.areas.includes(a)) };
    });
    const excluidas = atuais.filter((a) => !lista.some((f) => f.id === a.id));
    if (excluidas.length) {
      const [emUso] = await this.db
        .select({ nome: funcionarios.nome, funcaoId: funcionarios.funcaoId })
        .from(funcionarios)
        .where(
          and(
            eq(funcionarios.restauranteId, restauranteId),
            eq(funcionarios.ativo, true),
            inArray(
              funcionarios.funcaoId,
              excluidas.map((e) => e.id),
            ),
          ),
        )
        .limit(1);
      if (emUso) {
        const nome = excluidas.find((e) => e.id === emUso.funcaoId)?.nome;
        throw new BadRequestException(
          `${emUso.nome} está com a função ${nome}. Troque a função dele em Profissionais antes de excluir.`,
        );
      }
    }
    return lista;
  }

  listar(situacao?: Situacao): Promise<Restaurante[]> {
    const consulta = this.db.select().from(restaurantes).orderBy(desc(restaurantes.criadoEm));
    return situacao ? consulta.where(eq(restaurantes.situacao, situacao)) : consulta;
  }

  /** Aprova a loja e começa o teste grátis de 30 dias (só na primeira aprovação). */
  async aprovar(id: string): Promise<Restaurante> {
    const restaurante = await this.buscar(id);
    const [aprovado] = await this.db
      .update(restaurantes)
      .set({ situacao: 'aprovado' })
      .where(eq(restaurantes.id, restaurante.id))
      .returning();
    await this.db
      .insert(assinaturas)
      .values({ restauranteId: restaurante.id, testeIniciadoEm: new Date() })
      .onConflictDoNothing({ target: assinaturas.restauranteId });
    return aprovado;
  }

  async recusar(id: string): Promise<Restaurante> {
    const restaurante = await this.buscar(id);
    const [recusado] = await this.db
      .update(restaurantes)
      .set({ situacao: 'recusado', aberto: false })
      .where(eq(restaurantes.id, restaurante.id))
      .returning();
    return recusado;
  }

  private async buscar(id: string): Promise<Restaurante> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException('Restaurante não encontrado.');
    const [restaurante] = await this.db.select().from(restaurantes).where(eq(restaurantes.id, id)).limit(1);
    if (!restaurante) throw new NotFoundException('Restaurante não encontrado.');
    return restaurante;
  }
}
