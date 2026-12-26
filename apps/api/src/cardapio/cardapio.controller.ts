import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ESTOQUE_MAXIMO, FIDELIDADE_MAXIMO, FIDELIDADE_MINIMO } from '@pedeai/shared';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import {
  booleanoOpcional,
  inteiroAnulavel,
  inteiroObrigatorio,
  inteiroOpcional,
  textoAnulavel,
  textoObrigatorio,
  textoOpcional,
  fotoAnulavel,
  pontoOpcional,
} from '../comum/validar.js';
import { CardapioService, type DadosGrupo, type DadosItem } from './cardapio.service.js';
import { lerCodigos } from '../fiscal/ler-codigos.js';
import { cardapioEmHtml, cardapioEmPdf, nomeDoArquivo } from './impressao.js';

function lerGrupo(corpo: unknown): DadosGrupo {
  const opcoesBrutas = (corpo as Record<string, unknown> | null | undefined)?.opcoes;
  if (!Array.isArray(opcoesBrutas)) throw new BadRequestException('Informe as opções do grupo.');
  return {
    nome: textoObrigatorio(corpo, 'nome', 'o nome do grupo (ex.: Ponto da carne)'),
    minimo: inteiroOpcional(corpo, 'minimo', 'O mínimo de escolhas') ?? 0,
    maximo: inteiroOpcional(corpo, 'maximo', 'O máximo de escolhas', 1) ?? 1,
    opcoes: opcoesBrutas.map((o) => ({
      nome: textoObrigatorio(o, 'nome', 'o nome de cada opção'),
      precoCentavos: inteiroOpcional(o, 'precoCentavos', 'O preço da opção') ?? 0,
    })),
  };
}

function lerItem(corpo: unknown): DadosItem {
  const dados: DadosItem = {
    nome: textoOpcional(corpo, 'nome'),
    descricao: textoAnulavel(corpo, 'descricao'),
    precoCentavos: inteiroOpcional(corpo, 'precoCentavos', 'O preço'),
    custoCentavos: inteiroAnulavel(corpo, 'custoCentavos', 'O custo'),
    categoriaId: textoAnulavel(corpo, 'categoriaId'),
    fotoUrl: fotoAnulavel(corpo, 'fotoUrl'),
    tempoPreparoMin: inteiroAnulavel(corpo, 'tempoPreparoMin', 'O tempo de preparo', 1),
    // Programa de fidelidade: a cada N compradas, 1 grátis. null tira o produto do programa.
    fidelidadeMeta: inteiroAnulavel(corpo, 'fidelidadeMeta', 'A quantidade de compras para o brinde', FIDELIDADE_MINIMO),
    // Unidades em estoque: cada pedido baixa sozinho. null = sem controle.
    estoque: inteiroAnulavel(corpo, 'estoque', 'O estoque'),
    estoqueMinimo: inteiroAnulavel(corpo, 'estoqueMinimo', 'O estoque mínimo'),
    // Códigos de imposto da nota fiscal; null = usa o padrão da loja.
    ...lerCodigos(corpo),
    disponivel: booleanoOpcional(corpo, 'disponivel'),
    ordem: inteiroOpcional(corpo, 'ordem', 'A ordem'),
  };
  if (dados.fidelidadeMeta != null && dados.fidelidadeMeta > FIDELIDADE_MAXIMO) {
    throw new BadRequestException(`A quantidade de compras para o brinde deve ser até ${FIDELIDADE_MAXIMO}.`);
  }
  if ((dados.estoque ?? 0) > ESTOQUE_MAXIMO || (dados.estoqueMinimo ?? 0) > ESTOQUE_MAXIMO) {
    throw new BadRequestException('Quantidade em estoque grande demais.');
  }
  return Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined)) as DadosItem;
}

/** Quem coloca ou tira um produto do programa de fidelidade é só o dono; o profissional edita o resto do cardápio. */
async function restauranteParaItem(cardapio: CardapioService, usuarioId: string, dados: DadosItem): Promise<string> {
  return 'fidelidadeMeta' in dados
    ? cardapio.restauranteDoDono(usuarioId)
    : cardapio.restauranteDoDono(usuarioId, 'cardapio');
}

/** Cardápio do restaurante do usuário logado. */
@Controller('restaurantes/meu')
@UseGuards(AutenticadoGuard)
export class MeuCardapioController {
  constructor(private readonly cardapio: CardapioService) {}

  @Get('cardapio')
  async ver(@UsuarioAtual() u: Usuario) {
    return this.cardapio.montar(await this.cardapio.restauranteDoDono(u.id, 'cardapio'));
  }

  @Post('categorias')
  async criarCategoria(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.cardapio.criarCategoria(
      await this.cardapio.restauranteDoDono(u.id, 'cardapio'),
      textoObrigatorio(corpo, 'nome', 'o nome da categoria'),
      inteiroOpcional(corpo, 'ordem', 'A ordem'),
    );
  }

  @Patch('categorias/:id')
  async editarCategoria(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const dados = {
      nome: textoOpcional(corpo, 'nome'),
      ordem: inteiroOpcional(corpo, 'ordem', 'A ordem'),
      ativa: booleanoOpcional(corpo, 'ativa'),
    };
    return this.cardapio.editarCategoria(
      await this.cardapio.restauranteDoDono(u.id, 'cardapio'),
      id,
      Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined)),
    );
  }

  @Delete('categorias/:id')
  @HttpCode(204)
  async apagarCategoria(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.cardapio.apagarCategoria(await this.cardapio.restauranteDoDono(u.id, 'cardapio'), id);
  }

  @Post('itens')
  async criarItem(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    const dados = lerItem(corpo);
    return this.cardapio.criarItem(await restauranteParaItem(this.cardapio, u.id, dados), {
      ...dados,
      nome: textoObrigatorio(corpo, 'nome', 'o nome do item'),
      precoCentavos: inteiroObrigatorio(corpo, 'precoCentavos', 'O preço'),
    });
  }

  /** Edita o item. Para pausar um item esgotado: { "disponivel": false }. */
  @Patch('itens/:id')
  async editarItem(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    const dados = lerItem(corpo);
    return this.cardapio.editarItem(await restauranteParaItem(this.cardapio, u.id, dados), id, dados);
  }

  /** Chegou mercadoria: soma ao estoque de agora. Ex.: { "quantidade": 24 }. */
  @Post('itens/:id/estoque')
  @HttpCode(200)
  async reporEstoque(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.cardapio.reporEstoque(
      await this.cardapio.restauranteDoDono(u.id, 'cardapio'),
      id,
      inteiroObrigatorio(corpo, 'quantidade', 'A quantidade', 1),
    );
  }

  @Delete('itens/:id')
  @HttpCode(204)
  async apagarItem(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.cardapio.apagarItem(await this.cardapio.restauranteDoDono(u.id, 'cardapio'), id);
  }

  @Post('itens/:id/grupos')
  async criarGrupo(@UsuarioAtual() u: Usuario, @Param('id') itemId: string, @Body() corpo: unknown) {
    return this.cardapio.criarGrupo(await this.cardapio.restauranteDoDono(u.id, 'cardapio'), itemId, lerGrupo(corpo));
  }

  @Put('grupos/:id')
  async substituirGrupo(@UsuarioAtual() u: Usuario, @Param('id') id: string, @Body() corpo: unknown) {
    return this.cardapio.substituirGrupo(await this.cardapio.restauranteDoDono(u.id, 'cardapio'), id, lerGrupo(corpo));
  }

  @Delete('grupos/:id')
  @HttpCode(204)
  async apagarGrupo(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.cardapio.apagarGrupo(await this.cardapio.restauranteDoDono(u.id, 'cardapio'), id);
  }
}

/** Cardápio que os clientes veem, sem login (inclusive pelo QR Code da mesa). */
@Controller('lojas')
export class CardapioPublicoController {
  constructor(private readonly cardapio: CardapioService) {}

  // Sem lista pública de restaurantes: cada um divulga o seu link.
  @Get('link/:slug')
  porLink(@Param('slug') slug: string) {
    return this.cardapio.publicoPorLink(slug);
  }

  @Get(':id/cardapio')
  ver(@Param('id') id: string) {
    return this.cardapio.publico(id);
  }

  /** Cardápio em PDF para baixar (A4), com os itens disponíveis. */
  @Get(':id/cardapio/pdf')
  async pdf(@Param('id') id: string, @Res() res: Response) {
    const dados = await this.cardapio.paraImprimir(id);
    const pdf = await cardapioEmPdf(dados);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nomeDoArquivo(dados.restaurante.nome)}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdf);
  }

  /** Página do cardápio pronta para imprimir: já abre a janela de impressão (que também salva em PDF). */
  @Get(':id/cardapio/imprimir')
  async imprimir(@Param('id') id: string, @Res() res: Response) {
    const dados = await this.cardapio.paraImprimir(id);
    res.setHeader('Cache-Control', 'no-store');
    // A logomarca fica em <api>/imagens/<id>: três pastas acima de /lojas/<id>/cardapio/imprimir.
    res.type('html').send(cardapioEmHtml(dados, '../../../'));
  }

  /** Ex.: /lojas/<id>/taxa-entrega?latitude=-20.33&longitude=-40.29 → { taxaEntregaCentavos, distanciaMetros }. */
  @Get(':id/taxa-entrega')
  cotar(@Param('id') id: string, @Query('latitude') latitude?: string, @Query('longitude') longitude?: string) {
    const ponto = pontoOpcional({
      latitude: latitude ? Number(latitude) : undefined,
      longitude: longitude ? Number(longitude) : undefined,
    });
    if (!ponto || !Number.isFinite(ponto.latitude) || !Number.isFinite(ponto.longitude))
      throw new BadRequestException('Informe o ponto de entrega.');
    return this.cardapio.cotarEntrega(id, ponto);
  }
}
