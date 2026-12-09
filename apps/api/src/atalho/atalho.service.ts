import { readFile } from 'node:fs/promises';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { idValido } from '../comum/validar.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { imagens, restaurantes } from '../db/schema.js';

export const TAMANHOS_ICONE = [192, 512] as const;
const LOGO_PEDEAI = new URL('../../assets/logo-pedeai.png', import.meta.url);

/**
 * Atalho na tela inicial do celular para o link de pedidos de cada restaurante:
 * o manifesto do app web e o ícone feito com a logomarca da loja.
 */
@Injectable()
export class AtalhoService {
  private readonly icones = new Map<string, Buffer>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private async loja(slug: string) {
    const [loja] = await this.db
      .select({ nome: restaurantes.nome, slug: restaurantes.slug, logoUrl: restaurantes.logoUrl })
      .from(restaurantes)
      .where(eq(restaurantes.slug, slug.toLowerCase()))
      .limit(1);
    if (!loja?.slug) throw new NotFoundException('Restaurante não encontrado. Confira o link.');
    return loja;
  }

  async manifesto(slug: string) {
    const loja = await this.loja(slug);
    const inicio = `${this.config.appUrl}/r/${loja.slug}`;
    return {
      id: `/r/${loja.slug}`,
      name: loja.nome,
      short_name: nomeCurto(loja.nome),
      description: `Cardápio e pedidos de ${loja.nome}`,
      lang: 'pt-BR',
      start_url: inicio,
      // O app inteiro, para o carrinho e o acompanhamento do pedido abrirem dentro do atalho.
      scope: `${this.config.appUrl}/`,
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#EA580C',
      // Caminhos relativos ao manifesto: funcionam com a API em /api ou em outro endereço.
      icons: TAMANHOS_ICONE.map((t) => ({
        src: `icone-${t}.png`,
        sizes: `${t}x${t}`,
        type: 'image/png',
        purpose: 'any',
      })),
    };
  }

  /** Ícone quadrado com a logomarca centralizada em fundo branco (ou a logo do PedeAí, se a loja não tiver). */
  async icone(slug: string, tamanho: number): Promise<Buffer> {
    if (!(TAMANHOS_ICONE as readonly number[]).includes(tamanho)) throw new NotFoundException('Tamanho inválido.');
    const loja = await this.loja(slug);
    const chave = `${loja.logoUrl ?? 'pedeai'}|${tamanho}`;
    const pronto = this.icones.get(chave);
    if (pronto) return pronto;

    const logo = (await this.bytesDaLogo(loja.logoUrl)) ?? (await readFile(LOGO_PEDEAI));
    const margem = Math.round(tamanho * 0.1);
    const miolo = await sharp(logo)
      .resize(tamanho - 2 * margem, tamanho - 2 * margem, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer();
    const icone = await sharp({
      create: { width: tamanho, height: tamanho, channels: 3, background: '#ffffff' },
    })
      .composite([{ input: miolo, top: margem, left: margem }])
      .png()
      .toBuffer();
    if (this.icones.size > 500) this.icones.clear();
    this.icones.set(chave, icone);
    return icone;
  }

  private async bytesDaLogo(url: string | null): Promise<Buffer | null> {
    const id = url?.match(/^\/imagens\/([0-9a-f-]{36})$/i)?.[1];
    if (!id || !idValido(id)) return null;
    const [img] = await this.db.select({ dados: imagens.dados }).from(imagens).where(eq(imagens.id, id));
    return img ? Buffer.from(img.dados) : null;
  }
}

/** Nome que cabe embaixo do ícone: palavras inteiras até 20 letras. */
export function nomeCurto(nome: string) {
  if (nome.length <= 20) return nome;
  let curto = '';
  for (const p of nome.split(/\s+/)) {
    if ((curto ? `${curto} ${p}` : p).length > 20) break;
    curto = curto ? `${curto} ${p}` : p;
  }
  return curto || nome.slice(0, 20);
}
