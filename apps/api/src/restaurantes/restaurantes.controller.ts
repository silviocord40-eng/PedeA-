import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AutenticadoGuard, Papeis, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import {
  booleanoOpcional,
  fotoAnulavel,
  inteiroOpcional,
  textoAnulavel,
  textoObrigatorio,
  textoOpcional,
} from '../comum/validar.js';
import { lerHorarios } from '../comum/horarios.js';
import { RestaurantesService } from './restaurantes.service.js';

@Controller('restaurantes')
@UseGuards(AutenticadoGuard)
export class RestaurantesController {
  constructor(private readonly restaurantes: RestaurantesService) {}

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
      horarios: lerHorarios(corpo),
    });
  }

  @Get('meu')
  meu(@UsuarioAtual() usuario: Usuario) {
    return this.restaurantes.doDono(usuario.id);
  }

  /** Confere se um link está livre (ex.: /restaurantes/link-disponivel?link=moqueca-da-praia). */
  @Get('link-disponivel')
  async linkDisponivel(@UsuarioAtual() usuario: Usuario, @Query('link') link?: string) {
    const meu = await this.restaurantes.doDono(usuario.id).catch(() => null);
    return this.restaurantes.linkDisponivel(link ?? '', meu?.id);
  }

  /** Link de pedidos para divulgar no WhatsApp e no Instagram, com o QR Code. */
  @Get('meu/link')
  link(@UsuarioAtual() usuario: Usuario) {
    return this.restaurantes.linkDePedidos(usuario.id);
  }

  /** Ex.: { "aberto": true } abre a loja para pedidos. */
  @Patch('meu')
  ajustar(@UsuarioAtual() usuario: Usuario, @Body() corpo: unknown) {
    const dados = {
      aberto: booleanoOpcional(corpo, 'aberto'),
      aceitaDelivery: booleanoOpcional(corpo, 'aceitaDelivery'),
      taxaEntregaCentavos: inteiroOpcional(corpo, 'taxaEntregaCentavos', 'A taxa de entrega'),
      logoUrl: fotoAnulavel(corpo, 'logoUrl'),
      fotoUrl: fotoAnulavel(corpo, 'fotoUrl'),
      comissaoGarcons: booleanoOpcional(corpo, 'comissaoGarcons'),
      aceitaRetirada: booleanoOpcional(corpo, 'aceitaRetirada'),
      slug: textoOpcional(corpo, 'slug'),
      nome: textoOpcional(corpo, 'nome'),
      enderecoTexto: textoOpcional(corpo, 'endereco'),
      descricao: textoAnulavel(corpo, 'descricao'),
      horarios: lerHorarios(corpo),
      tempoEntregaMin: inteiroOpcional(corpo, 'tempoEntregaMin', 'O tempo mínimo de entrega', 1),
      tempoEntregaMax: inteiroOpcional(corpo, 'tempoEntregaMax', 'O tempo máximo de entrega', 1),
      tempoRetiradaMin: inteiroOpcional(corpo, 'tempoRetiradaMin', 'O tempo mínimo de retirada', 1),
      tempoRetiradaMax: inteiroOpcional(corpo, 'tempoRetiradaMax', 'O tempo máximo de retirada', 1),
    };
    return this.restaurantes.ajustar(
      usuario.id,
      Object.fromEntries(Object.entries(dados).filter(([, v]) => v !== undefined)),
    );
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
