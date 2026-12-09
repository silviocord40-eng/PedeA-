import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  diasRestantesDeTeste,
  fimDoTeste,
  formatarPreco,
  normalizarCnpj,
  normalizarTelefone,
  PRECO_PLANO_CENTAVOS,
  statusAssinatura,
} from '@pedeai/shared';
import { desc, eq } from 'drizzle-orm';
import type { Usuario } from '../auth/auth.service.js';
import { DB, type Db } from '../db/db.js';
import { assinaturas, restaurantes, usuarios } from '../db/schema.js';

export type Restaurante = typeof restaurantes.$inferSelect;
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
}

const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

@Injectable()
export class RestaurantesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** O dono cadastra a loja; ela fica pendente até o admin aprovar. */
  async cadastrar(dono: Usuario, dados: DadosCadastro): Promise<Restaurante> {
    const cnpj = normalizarCnpj(dados.cnpj);
    if (!cnpj) throw new BadRequestException('CNPJ inválido.');
    const telefone = normalizarTelefone(dados.telefone);
    if (!telefone) throw new BadRequestException('Informe um celular válido com DDD para o restaurante.');

    const uf = dados.uf?.toUpperCase();
    if (uf && !UFS.includes(uf)) throw new BadRequestException('Estado (UF) inválido.');

    const [existente] = await this.db.select().from(restaurantes).where(eq(restaurantes.donoId, dono.id)).limit(1);
    if (existente) throw new ConflictException('Você já cadastrou um restaurante.');
    const [mesmoCnpj] = await this.db.select().from(restaurantes).where(eq(restaurantes.cnpj, cnpj)).limit(1);
    if (mesmoCnpj) throw new ConflictException('Já existe um restaurante com este CNPJ.');

    const [restaurante] = await this.db
      .insert(restaurantes)
      .values({
        donoId: dono.id,
        nome: dados.nome,
        cnpj,
        telefone,
        enderecoTexto: dados.endereco,
        ...(dados.cidade ? { cidade: dados.cidade } : {}),
        ...(uf ? { uf } : {}),
        logoUrl: dados.logoUrl ?? null,
        fotoUrl: dados.fotoUrl ?? null,
      })
      .returning();
    if (dono.papel === 'cliente') {
      await this.db.update(usuarios).set({ papel: 'restaurante' }).where(eq(usuarios.id, dono.id));
    }
    return restaurante;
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

  /** Abrir/fechar a loja, aceitar delivery, taxa de entrega, logomarca e foto. */
  async ajustar(
    donoId: string,
    dados: {
      aberto?: boolean;
      aceitaDelivery?: boolean;
      taxaEntregaCentavos?: number;
      logoUrl?: string | null;
      fotoUrl?: string | null;
      comissaoGarcons?: boolean;
    },
  ) {
    const atual = await this.doDono(donoId);
    if (Object.keys(dados).length === 0) throw new BadRequestException('Nada para alterar.');
    if (dados.aberto && atual.situacao !== 'aprovado') {
      throw new BadRequestException('A loja só pode abrir depois que o cadastro for aprovado.');
    }
    const [r] = await this.db.update(restaurantes).set(dados).where(eq(restaurantes.id, atual.id)).returning();
    return r;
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
