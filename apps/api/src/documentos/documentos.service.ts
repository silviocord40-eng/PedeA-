import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { jwtVerify, SignJWT } from 'jose';
import { idValido } from '../comum/validar.js';
import { CONFIG, type Config } from '../config.js';
import { DB, type Db } from '../db/db.js';
import { documentos } from '../db/schema.js';

/** Tamanho máximo de cada arquivo. */
export const MAX_BYTES_DOCUMENTO = 10 * 1024 * 1024;
/** Quantos documentos cada restaurante pode guardar. */
const MAX_DOCUMENTOS = 200;
/** Por quanto tempo o link de download vale. */
const VALIDADE_LINK = '5m';

/** Arquivos aceitos, pela extensão. O tipo enviado pelo aparelho não é confiável. */
const TIPOS: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  txt: 'text/plain',
  csv: 'text/csv',
  xml: 'application/xml',
  zip: 'application/zip',
};
export const EXTENSOES_DOCUMENTO = Object.keys(TIPOS);

/** Tipos que o navegador mostra na tela (os outros só podem ser baixados). */
export function podeVer(tipo: string) {
  return (
    tipo === 'application/pdf' ||
    tipo === 'text/plain' ||
    tipo === 'text/csv' ||
    tipo.startsWith('image/')
  );
}

export interface ArquivoRecebido {
  originalname: string;
  size: number;
  buffer: Buffer;
}

type Documento = typeof documentos.$inferSelect;

/** Documentação do restaurante: o dono envia arquivos, dá um nome a cada um, baixa e exclui. */
@Injectable()
export class DocumentosService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async listar(restauranteId: string) {
    const lista = await this.db
      .select({
        id: documentos.id,
        nome: documentos.nome,
        nomeArquivo: documentos.nomeArquivo,
        tipo: documentos.tipo,
        tamanho: documentos.tamanho,
        criadoEm: documentos.criadoEm,
      })
      .from(documentos)
      .where(eq(documentos.restauranteId, restauranteId))
      .orderBy(desc(documentos.criadoEm));
    return lista;
  }

  async enviar(
    restauranteId: string,
    nomeInformado: string | undefined,
    arquivo: ArquivoRecebido | undefined,
  ) {
    if (!arquivo)
      throw new BadRequestException('Escolha um arquivo para enviar.');
    if (arquivo.size === 0)
      throw new BadRequestException('O arquivo está vazio.');
    if (arquivo.size > MAX_BYTES_DOCUMENTO)
      throw new BadRequestException(
        'O arquivo é grande demais (máximo 10 MB).',
      );
    const nomeArquivo = limparNomeArquivo(arquivo.originalname);
    const extensao = nomeArquivo.split('.').pop()?.toLowerCase() ?? '';
    const tipo = nomeArquivo.includes('.') ? TIPOS[extensao] : undefined;
    if (!tipo) {
      throw new BadRequestException(
        'Tipo de arquivo não aceito. Envie PDF, foto, Word, Excel, texto ou ZIP.',
      );
    }
    const nome = validarNome(
      nomeInformado || nomeArquivo.replace(/\.[^.]+$/, ''),
    );
    const quantos = await this.db.$count(
      documentos,
      eq(documentos.restauranteId, restauranteId),
    );
    if (quantos >= MAX_DOCUMENTOS) {
      throw new BadRequestException(
        `Limite de ${MAX_DOCUMENTOS} documentos. Exclua algum para enviar outro.`,
      );
    }
    const [d] = await this.db
      .insert(documentos)
      .values({
        restauranteId,
        nome,
        nomeArquivo,
        tipo,
        tamanho: arquivo.size,
        dados: arquivo.buffer,
      })
      .returning();
    return publicar(d!);
  }

  async renomear(restauranteId: string, id: string, nome: string) {
    await this.doRestaurante(restauranteId, id);
    const [d] = await this.db
      .update(documentos)
      .set({ nome: validarNome(nome) })
      .where(eq(documentos.id, id))
      .returning();
    return publicar(d!);
  }

  async remover(restauranteId: string, id: string) {
    await this.doRestaurante(restauranteId, id);
    await this.db.delete(documentos).where(eq(documentos.id, id));
  }

  /**
   * Link de download que vale por alguns minutos e não precisa de login: assim o celular
   * pode abrir o arquivo no navegador, e o token da sessão não vai no endereço.
   */
  async link(restauranteId: string, id: string, ver = false) {
    const d = await this.doRestaurante(restauranteId, id);
    const abrir = ver && podeVer(d.tipo);
    const chave = await new SignJWT({
      doc: id,
      ...(abrir ? { ver: true } : {}),
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(VALIDADE_LINK)
      .sign(this.segredoLinks());
    return { url: `/documentos/${chave}` };
  }

  async baixar(chave: string) {
    let id: unknown;
    let ver = false;
    try {
      const { payload } = await jwtVerify(chave, this.segredoLinks(), {
        algorithms: ['HS256'],
      });
      id = payload.doc;
      ver = payload.ver === true;
    } catch {
      throw new NotFoundException(
        'Este link venceu. Volte à Documentação e abra o documento de novo.',
      );
    }
    if (typeof id !== 'string' || !idValido(id))
      throw new NotFoundException('Documento não encontrado.');
    const [d] = await this.db
      .select({
        nomeArquivo: documentos.nomeArquivo,
        tipo: documentos.tipo,
        dados: documentos.dados,
      })
      .from(documentos)
      .where(eq(documentos.id, id));
    if (!d) throw new NotFoundException('Documento não encontrado.');
    return { ...d, ver: ver && podeVer(d.tipo) };
  }

  private async doRestaurante(
    restauranteId: string,
    id: string,
  ): Promise<Documento> {
    if (!idValido(id)) throw new NotFoundException('Documento não encontrado.');
    const [d] = await this.db
      .select()
      .from(documentos)
      .where(
        and(eq(documentos.id, id), eq(documentos.restauranteId, restauranteId)),
      )
      .limit(1);
    if (!d) throw new NotFoundException('Documento não encontrado.');
    return d;
  }

  /** Segredo próprio dos links, para que a chave de download nunca sirva como login. */
  private segredoLinks() {
    return new TextEncoder().encode(`${this.config.jwtSecret}:documentos`);
  }
}

function validarNome(nome: string) {
  const n = nome.trim().replace(/\s+/g, ' ');
  if (!n) throw new BadRequestException('Dê um nome ao documento.');
  if (n.length > 120)
    throw new BadRequestException('Nome muito longo (máximo 120 letras).');
  return n;
}

/** Tira pastas e caracteres de controle do nome do arquivo. */
function limparNomeArquivo(nome: string) {
  const base = [...(nome.split(/[\\/]/).pop() ?? '')]
    .filter(
      (c) => c !== '"' && c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) !== 0x7f,
    )
    .join('')
    .trim();
  return (base || 'arquivo').slice(-150);
}

function publicar(d: Documento) {
  return {
    id: d.id,
    nome: d.nome,
    nomeArquivo: d.nomeArquivo,
    tipo: d.tipo,
    tamanho: d.tamanho,
    criadoEm: d.criadoEm,
  };
}
