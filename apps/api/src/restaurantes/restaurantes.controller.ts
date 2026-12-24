import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AutenticadoGuard, Papeis, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import {
  booleanoOpcional,
  fotoAnulavel,
  inteiroAnulavel,
  inteiroObrigatorio,
  inteiroOpcional,
  pontoOpcional,
  textoAnulavel,
  textoObrigatorio,
  textoOpcional,
} from '../comum/validar.js';
import { AREAS, type Area, CARGOS, normalizarTelefone, type PermissoesCargos } from '@pedeai/shared';
import type { FuncaoNova } from './restaurantes.service.js';
import { lerHorarios } from '../comum/horarios.js';
import { RecebimentoService } from './recebimento.service.js';
import { RestaurantesService } from './restaurantes.service.js';

/** { "local": { "latitude": -20.33, "longitude": -40.29 } } marca a loja no mapa; { "local": null } desmarca. */
function lerLocal(corpo: unknown): { latitude?: number | null; longitude?: number | null } {
  const c = corpo as Record<string, unknown> | null | undefined;
  if (!c || !('local' in c)) return {};
  const ponto = pontoOpcional(c.local);
  return { latitude: ponto?.latitude ?? null, longitude: ponto?.longitude ?? null };
}

@Controller('restaurantes')
@UseGuards(AutenticadoGuard)
export class RestaurantesController {
  constructor(
    private readonly restaurantes: RestaurantesService,
    private readonly recebimento: RecebimentoService,
  ) {}

  @Post()
  cadastrar(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    return this.restaurantes.cadastrar(usuario, {
      nome: textoObrigatorio(corpo, 'nome', 'o nome do restaurante'),
      cnpj: textoObrigatorio(corpo, 'cnpj', 'o CNPJ'),
      telefone: textoObrigatorio(corpo, 'telefone', 'o celular do restaurante'),
      endereco: textoObrigatorio(corpo, 'endereco', 'o endereço do restaurante'),
      cidade: textoOpcional(corpo, 'cidade'),
      uf: textoOpcional(corpo, 'uf'),
      logoUrl: fotoAnulavel(corpo, 'logoUrl'),
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl'),
      slug: textoOpcional(corpo, 'slug'),
      descricao: textoAnulavel(corpo, 'descricao'),
      whatsapp: lerWhatsApp(corpo),
      horarios: lerHorarios(corpo),
    });
  }

  @Get('meu')
  meu(@UsuarioAtual() usuario: Usuario) {
    return this.restaurantes.doUsuario(usuario.id);
  }

  /** Dono do restaurante, ou o dono do restaurante onde o profissional trabalha (se a função dele pode). */
  private async donoPara(usuario: Usuario, area: Area, soDono: boolean) {
    const r = await this.restaurantes.doUsuario(usuario.id);
    if (r.acesso.dono) return usuario.id;
    if (soDono) throw new ForbiddenException('Só o dono do restaurante pode mudar isso.');
    if (!r.acesso.areas.includes(area)) {
      throw new ForbiddenException('Sua função não tem acesso a esta parte do painel. Fale com o dono do restaurante.');
    }
    return r.donoId;
  }

  /** Confere se um link está livre (ex.: /restaurantes/link-disponivel?link=moqueca-da-praia). */
  @Get('link-disponivel')
  async linkDisponivel(@UsuarioAtual() usuario: Usuario, @Query('link') link?: string) {
    const meu = await this.restaurantes.doUsuario(usuario.id).catch(() => null);
    return this.restaurantes.linkDisponivel(link ?? '', meu?.id);
  }

  /** Link de pedidos para divulgar no WhatsApp e no Instagram, com o QR Code. */
  @Get('meu/link')
  async link(@UsuarioAtual() usuario: Usuario) {
    return this.restaurantes.linkDePedidos(await this.donoPara(usuario, 'loja', false));
  }

  /** Receber pelo app: se a loja já tem conta de recebimento no gateway (Pix e cartão vão direto para ela). */
  @Get('meu/recebimento')
  async verRecebimento(@UsuarioAtual() usuario: Usuario) {
    return this.recebimento.situacao(await this.meuId(usuario, false));
  }

  /**
   * Abre a conta de recebimento: { email, faturamentoMensalCentavos, cep, endereco, numero, bairro, complemento?,
   * cpfCnpj? (padrão: CNPJ da loja), celular?, tipoEmpresa (CNPJ: MEI, LIMITED, INDIVIDUAL, ASSOCIATION),
   * nascimento (CPF: AAAA-MM-DD) }. Ou, para quem já tem conta no gateway: { contaId }. Só o dono.
   */
  @Post('meu/recebimento')
  async abrirRecebimento(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const id = await this.meuId(usuario, true);
    const contaId = textoOpcional(corpo, 'contaId');
    if (contaId) return this.recebimento.usarContaExistente(id, contaId);
    return this.recebimento.abrirConta(id, {
      email: textoObrigatorio(corpo, 'email', 'o e-mail para a conta de recebimento'),
      cpfCnpj: textoOpcional(corpo, 'cpfCnpj'),
      celular: textoOpcional(corpo, 'celular'),
      faturamentoMensalCentavos: inteiroObrigatorio(corpo, 'faturamentoMensalCentavos', 'O faturamento mensal', 1),
      cep: textoObrigatorio(corpo, 'cep', 'o CEP'),
      endereco: textoObrigatorio(corpo, 'endereco', 'a rua'),
      numero: textoObrigatorio(corpo, 'numero', 'o número'),
      complemento: textoOpcional(corpo, 'complemento'),
      bairro: textoObrigatorio(corpo, 'bairro', 'o bairro'),
      nascimento: textoOpcional(corpo, 'nascimento'),
      tipoEmpresa: textoOpcional(corpo, 'tipoEmpresa'),
    });
  }

  /** Formas de receber, em Minha loja: { online?, naEntrega? }. Pelo menos uma fica ligada. Só o dono. */
  @Patch('meu/recebimento')
  async escolherFormas(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    return this.recebimento.escolherFormas(await this.meuId(usuario, true), {
      online: booleanoOpcional(corpo, 'online'),
      naEntrega: booleanoOpcional(corpo, 'naEntrega'),
    });
  }

  /** Para de receber pelo app (para trocar de conta). Só o dono. */
  @Delete('meu/recebimento')
  async desconectarRecebimento(@UsuarioAtual() usuario: Usuario) {
    return this.recebimento.desconectar(await this.meuId(usuario, true));
  }

  private async meuId(usuario: Usuario, soDono: boolean): Promise<string> {
    return (await this.restaurantes.doDono(await this.donoPara(usuario, 'loja', soDono))).id;
  }

  /** Ex.: { "aberto": true } abre a loja para pedidos. */
  @Patch('meu')
  async ajustar(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const dados = {
      aberto: booleanoOpcional(corpo, 'aberto'),
      aceitaDelivery: booleanoOpcional(corpo, 'aceitaDelivery'),
      taxaEntregaCentavos: inteiroOpcional(corpo, 'taxaEntregaCentavos', 'A taxa de entrega'),
      taxaPorKmCentavos: inteiroAnulavel(corpo, 'taxaPorKmCentavos', 'O valor por km'),
      distanciaInclusaMetros: inteiroOpcional(corpo, 'distanciaInclusaMetros', 'A distância incluída na taxa'),
      entregaGratisAcimaCentavos: inteiroAnulavel(corpo, 'entregaGratisAcimaCentavos', 'O valor da entrega grátis', 1),
      raioEntregaMetros: inteiroAnulavel(corpo, 'raioEntregaMetros', 'A distância máxima de entrega', 100),
      ...lerLocal(corpo),
      logoUrl: fotoAnulavel(corpo, 'logoUrl'),
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl'),
      comissaoGarcons: booleanoOpcional(corpo, 'comissaoGarcons'),
      distribuirMesas: booleanoOpcional(corpo, 'distribuirMesas'),
      atendeMesas: booleanoOpcional(corpo, 'atendeMesas'),
      cardapioMesa: lerCardapioMesa(corpo),
      aceitaRetirada: booleanoOpcional(corpo, 'aceitaRetirada'),
      slug: textoOpcional(corpo, 'slug'),
      nome: textoOpcional(corpo, 'nome'),
      enderecoTexto: textoOpcional(corpo, 'endereco'),
      descricao: textoAnulavel(corpo, 'descricao'),
      whatsapp: lerWhatsApp(corpo),
      horarios: lerHorarios(corpo),
      permissoesCargos: lerPermissoes(corpo),
      funcoes: lerFuncoes(corpo),
      tempoEntregaMin: inteiroOpcional(corpo, 'tempoEntregaMin', 'O tempo mínimo de entrega', 1),
      tempoEntregaMax: inteiroOpcional(corpo, 'tempoEntregaMax', 'O tempo máximo de entrega', 1),
      tempoRetiradaMin: inteiroOpcional(corpo, 'tempoRetiradaMin', 'O tempo mínimo de retirada', 1),
      tempoRetiradaMax: inteiroOpcional(corpo, 'tempoRetiradaMax', 'O tempo máximo de retirada', 1),
    };
    const mudancas = Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined));
    // Comissão, acessos da equipe e o jeito de atender as mesas ficam com o dono; o resto, com quem tem acesso a "Minha loja".
    const soDono = [
      'permissoesCargos',
      'funcoes',
      'comissaoGarcons',
      'atendeMesas',
      'cardapioMesa',
      'distribuirMesas',
    ].some((campo) => campo in mudancas);
    return this.restaurantes.ajustar(await this.donoPara(usuario, 'loja', soDono), mudancas);
  }
}

@Controller('admin/restaurantes')
@UseGuards(AutenticadoGuard)
@Papeis('admin')
export class AdminRestaurantesController {
  constructor(private readonly restaurantes: RestaurantesService) {}

  @Post(':id/aprovar')
  @HttpCode(200)
  aprovar(@Param('id') id: string) {
    return this.restaurantes.aprovar(id);
  }

  @Post(':id/recusar')
  @HttpCode(200)
  recusar(@Param('id') id: string) {
    return this.restaurantes.recusar(id);
  }
}

/** Ex.: { "permissoesCargos": { "garcom": ["pedidos", "mesas"], "caixa": ["pedidos", "relatorios"] } }. */
function lerPermissoes(corpo: unknown): PermissoesCargos | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.permissoesCargos;
  if (valor === undefined) return undefined;
  if (!valor || typeof valor !== 'object' || Array.isArray(valor))
    throw new BadRequestException('Permissões inválidas.');
  const saida: PermissoesCargos = {};
  for (const [cargo, areas] of Object.entries(valor)) {
    if (!(CARGOS as readonly string[]).includes(cargo)) throw new BadRequestException(`Função inválida: ${cargo}.`);
    if (!Array.isArray(areas) || areas.some((a) => !(AREAS as readonly string[]).includes(a))) {
      throw new BadRequestException('Área de acesso inválida.');
    }
    saida[cargo as keyof PermissoesCargos] = [...new Set(areas as Area[])];
  }
  return saida;
}

/**
 * Lista completa das funções criadas pelo dono. Ex.: { "funcoes": [{ "id": "…", "nome": "Barman", "areas": ["pedidos"] },
 * { "nome": "Recepcionista", "areas": ["mesas"] }] }. Sem id é uma função nova; a que sumir da lista é excluída.
 */
function lerFuncoes(corpo: unknown): FuncaoNova[] | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.funcoes;
  if (valor === undefined) return undefined;
  if (!Array.isArray(valor)) throw new BadRequestException('Funções inválidas.');
  if (valor.length > 30) throw new BadRequestException('Crie até 30 funções.');
  return valor.map((f: unknown) => {
    const item = (f ?? {}) as Record<string, unknown>;
    const nome = typeof item.nome === 'string' ? item.nome.trim() : '';
    if (!nome) throw new BadRequestException('Dê um nome para a função.');
    if (nome.length > 40) throw new BadRequestException('O nome da função deve ter até 40 letras.');
    const areas = item.areas ?? [];
    if (!Array.isArray(areas) || areas.some((a) => !(AREAS as readonly string[]).includes(a))) {
      throw new BadRequestException('Área de acesso inválida.');
    }
    const id = typeof item.id === 'string' && item.id ? item.id : undefined;
    return { id, nome, areas: [...new Set(areas as Area[])] };
  });
}

/** WhatsApp da loja, com DDD: vazio ou null apaga. */
function lerWhatsApp(corpo: unknown): string | null | undefined {
  const texto = textoAnulavel(corpo, 'whatsapp');
  if (!texto) return texto;
  const numero = normalizarTelefone(texto);
  if (!numero) throw new BadRequestException('Informe um WhatsApp válido com DDD.');
  return numero;
}

/** { "cardapioMesa": "digital" } (o cliente pede pelo QR Code) ou "manual" (o garçom anota e lança no painel). */
function lerCardapioMesa(corpo: unknown): 'digital' | 'manual' | undefined {
  const valor = (corpo as Record<string, unknown> | null)?.cardapioMesa;
  if (valor === undefined) return undefined;
  if (valor !== 'digital' && valor !== 'manual')
    throw new BadRequestException('Escolha o cardápio das mesas: digital ou manual.');
  return valor;
}
