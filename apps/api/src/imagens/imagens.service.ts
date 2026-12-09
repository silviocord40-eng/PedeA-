import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { idValido } from '../comum/validar.js';
import { DB, type Db } from '../db/db.js';
import { imagens } from '../db/schema.js';

const TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 1024 * 1024;

@Injectable()
export class ImagensService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Recebe a foto como data URL (data:image/jpeg;base64,...), já reduzida pelo app. */
  async salvar(usuarioId: string, dataUrl: string) {
    const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
    if (!m || !TIPOS.includes(m[1]!)) throw new BadRequestException('Envie uma foto JPG, PNG ou WebP.');
    const dados = Buffer.from(m[2]!, 'base64');
    if (dados.length === 0) throw new BadRequestException('A foto está vazia.');
    if (dados.length > MAX_BYTES) throw new BadRequestException('A foto é grande demais (máximo 1 MB).');
    if (!confereAssinatura(m[1]!, dados)) throw new BadRequestException('O arquivo não parece ser uma imagem.');
    const [img] = await this.db.insert(imagens).values({ usuarioId, tipo: m[1]!, dados }).returning({ id: imagens.id });
    return { url: `/imagens/${img!.id}` };
  }

  async buscar(id: string) {
    if (!idValido(id)) throw new NotFoundException('Imagem não encontrada.');
    const [img] = await this.db
      .select({ tipo: imagens.tipo, dados: imagens.dados })
      .from(imagens)
      .where(eq(imagens.id, id));
    if (!img) throw new NotFoundException('Imagem não encontrada.');
    return img;
  }
}

/** Confere os primeiros bytes do arquivo, para não aceitar outra coisa disfarçada de imagem. */
function confereAssinatura(tipo: string, b: Buffer) {
  if (tipo === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (tipo === 'image/png')
    return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (tipo === 'image/webp') return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP';
  return false;
}
