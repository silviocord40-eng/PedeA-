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
  Query,
  UseGuards,
} from '@nestjs/common';
import { AutenticadoGuard, Papeis } from '../auth/auth.guard.js';
import { booleanoOpcional, textoObrigatorio, textoOpcional } from '../comum/validar.js';
import { AdminService } from './admin.service.js';
import { GestoresService } from './gestores.service.js';

const SITUACOES = ['pendente', 'aprovado', 'recusado'];
const STATUS = ['aguardando_aprovacao', 'teste', 'ativa', 'carencia', 'bloqueada'];

/** Área da equipe do PedeAí. O gestor só consulta: painel e restaurantes. Todo o resto é do administrador. */
@Controller('admin')
@UseGuards(AutenticadoGuard)
@Papeis('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly gestores: GestoresService,
  ) {}

  /** Números gerenciais. Ex.: /admin/painel?uf=ES&cidade=Vila%20Velha&dias=30 */
  @Get('painel')
  @Papeis('gestor')
  painel(@Query('uf') uf?: string, @Query('cidade') cidade?: string, @Query('dias') dias?: string) {
    return this.admin.painel({ uf: lerUf(uf), cidade: cidade?.trim() || undefined, dias: dias ? Number(dias) : undefined });
  }

  /** Restaurantes com a assinatura. Filtros: situacao, status (da assinatura), uf, cidade. */
  @Get('restaurantes')
  @Papeis('gestor')
  restaurantes(
    @Query('situacao') situacao?: string,
    @Query('status') status?: string,
    @Query('uf') uf?: string,
    @Query('cidade') cidade?: string,
  ) {
    if (situacao && !SITUACOES.includes(situacao)) throw new BadRequestException('Situação deve ser pendente, aprovado ou recusado.');
    if (status && !STATUS.includes(status)) throw new BadRequestException('Situação da assinatura inválida.');
    return this.admin.listar({ situacao, status, uf: lerUf(uf), cidade: cidade?.trim() || undefined });
  }

  /** Gestores: quem o administrador cadastrou para consultar o painel. */
  @Get('gestores')
  listarGestores() {
    return this.gestores.listar();
  }

  /** Ex.: { "nome": "Ana Lima", "telefone": "27999990000", "senha": "..." }. */
  @Post('gestores')
  criarGestor(@Body() corpo: unknown) {
    return this.gestores.criar({
      nome: textoObrigatorio(corpo, 'nome', 'o nome do gestor'),
      telefone: textoObrigatorio(corpo, 'telefone', 'o celular do gestor'),
      senha: textoObrigatorio(corpo, 'senha', 'uma senha para o gestor entrar'),
    });
  }

  /** Muda o nome, o celular, a senha ou { "habilitado": false } para tirar o acesso na hora. */
  @Patch('gestores/:id')
  editarGestor(@Param('id') id: string, @Body() corpo: unknown) {
    return this.gestores.editar(id, {
      nome: textoOpcional(corpo, 'nome'),
      telefone: textoOpcional(corpo, 'telefone'),
      senha: textoOpcional(corpo, 'senha'),
      habilitado: booleanoOpcional(corpo, 'habilitado'),
    });
  }

  @Delete('gestores/:id')
  @HttpCode(204)
  async removerGestor(@Param('id') id: string) {
    await this.gestores.remover(id);
  }
}

function lerUf(uf?: string) {
  if (!uf) return undefined;
  if (!/^[A-Za-z]{2}$/.test(uf)) throw new BadRequestException('Estado (UF) inválido.');
  return uf.toUpperCase();
}
