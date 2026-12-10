import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { CardapioService } from '../cardapio/cardapio.service.js';
import {
  booleanoOpcional,
  textoObrigatorio,
  textoOpcional,
} from '../comum/validar.js';
import {
  type ArquivoRecebido,
  DocumentosService,
  MAX_BYTES_DOCUMENTO,
} from './documentos.service.js';

const Multer = FileInterceptor('arquivo', {
  limits: { fileSize: MAX_BYTES_DOCUMENTO, files: 1 },
  // Nomes com acento (ex.: "Alvará.pdf") chegam certos.
  defParamCharset: 'utf8',
} as Parameters<typeof FileInterceptor>[1]);

/** Recebe o arquivo (multipart, campo "arquivo") e troca a mensagem de arquivo grande por uma em português. */
@Injectable()
class ArquivoInterceptor extends Multer {
  override async intercept(ctx: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(ctx, next);
    } catch (e) {
      if (e instanceof PayloadTooLargeException) {
        throw new PayloadTooLargeException(
          'O arquivo é grande demais (máximo 10 MB).',
        );
      }
      throw e;
    }
  }
}

/** Documentação do restaurante. Só o dono envia, vê, baixa e exclui. */
@Controller('restaurantes/meu/documentos')
@UseGuards(AutenticadoGuard)
export class MeusDocumentosController {
  constructor(
    private readonly documentos: DocumentosService,
    private readonly cardapio: CardapioService,
  ) {}

  private loja(u: Usuario) {
    return this.cardapio.restauranteDoDono(u.id);
  }

  @Get()
  async listar(@UsuarioAtual() u: Usuario) {
    return this.documentos.listar(await this.loja(u));
  }

  /** multipart/form-data: "arquivo" (até 10 MB) e "nome" (opcional; sem ele, vale o nome do arquivo). */
  @Post()
  @UseInterceptors(ArquivoInterceptor)
  async enviar(
    @UsuarioAtual() u: Usuario,
    @UploadedFile() arquivo: ArquivoRecebido | undefined,
    @Body() corpo: unknown,
  ) {
    return this.documentos.enviar(
      await this.loja(u),
      textoOpcional(corpo, 'nome'),
      arquivo,
    );
  }

  /** Ex.: { "nome": "Alvará 2027" }. */
  @Patch(':id')
  async renomear(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    return this.documentos.renomear(
      await this.loja(u),
      id,
      textoObrigatorio(corpo, 'nome', 'o nome do documento'),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  async remover(@UsuarioAtual() u: Usuario, @Param('id') id: string) {
    await this.documentos.remover(await this.loja(u), id);
  }

  /**
   * Devolve { "url": "/documentos/<chave>" }, que entrega o arquivo sem login por 5 minutos.
   * Com { "ver": true }, PDF, foto e texto abrem na tela em vez de baixar.
   */
  @Post(':id/link')
  @HttpCode(200)
  async link(
    @UsuarioAtual() u: Usuario,
    @Param('id') id: string,
    @Body() corpo: unknown,
  ) {
    const ver = booleanoOpcional(corpo, 'ver') ?? false;
    return this.documentos.link(await this.loja(u), id, ver);
  }
}

@Controller('documentos')
export class BaixarDocumentoController {
  constructor(private readonly documentos: DocumentosService) {}

  @Get(':chave')
  async baixar(@Param('chave') chave: string, @Res() res: Response) {
    const d = await this.documentos.baixar(chave);
    const ascii = d.nomeArquivo.replace(/[^\x20-\x7e]/g, '_');
    // Textos salvos no celular ou no computador quase sempre estão em UTF-8 (acentos certos).
    res.setHeader(
      'Content-Type',
      d.tipo.startsWith('text/') ? `${d.tipo}; charset=utf-8` : d.tipo,
    );
    res.setHeader(
      'Content-Disposition',
      `${d.ver ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.nomeArquivo)}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // O leitor de PDF do navegador não abre com "sandbox". Os tipos que abrem na tela
    // (PDF, foto e texto, conferidos pela extensão) não rodam scripts da página.
    if (!(d.ver && d.tipo === 'application/pdf')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    res.send(d.dados);
  }
}
