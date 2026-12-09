import { Body, Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AutenticadoGuard, UsuarioAtual } from '../auth/auth.guard.js';
import type { Usuario } from '../auth/auth.service.js';
import { textoObrigatorio } from '../comum/validar.js';
import { ImagensService } from './imagens.service.js';

@Controller('imagens')
export class ImagensController {
  constructor(private readonly imagens: ImagensService) {}

  /** Ex.: { "dataUrl": "data:image/jpeg;base64,..." }. Devolve { "url": "/imagens/<id>" }. */
  @Post()
  @UseGuards(AutenticadoGuard)
  enviar(@UsuarioAtual() u: Usuario, @Body() corpo: unknown) {
    return this.imagens.salvar(u.id, textoObrigatorio(corpo, 'dataUrl', 'a foto'));
  }

  /** As fotos são públicas (aparecem no cardápio) e nunca mudam: cache longo. */
  @Get(':id')
  async ver(@Param('id') id: string, @Res() res: Response) {
    const img = await this.imagens.buscar(id);
    res.setHeader('Content-Type', img.tipo);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(img.dados);
  }
}
