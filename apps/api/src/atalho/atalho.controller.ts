import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AtalhoService } from './atalho.service.js';

/** Para o cliente salvar o link de pedidos como atalho na tela inicial do celular. */
@Controller('lojas/link/:slug')
export class AtalhoController {
  constructor(private readonly atalho: AtalhoService) {}

  @Get('manifest.webmanifest')
  @Header('Content-Type', 'application/manifest+json; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=3600')
  manifesto(@Param('slug') slug: string) {
    return this.atalho.manifesto(slug);
  }

  @Get('icone-:tamanho.png')
  async icone(@Param('slug') slug: string, @Param('tamanho') tamanho: string, @Res() res: Response) {
    const png = await this.atalho.icone(slug, Number(tamanho));
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(png);
  }
}
