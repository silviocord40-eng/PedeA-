import { BadRequestException } from '@nestjs/common';
import { normalizarCpf } from '@pedeai/shared';

/** Lê um campo de texto obrigatório do corpo da requisição. */
export function textoObrigatorio(corpo: unknown, campo: string, rotulo: string): string {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new BadRequestException(`Informe ${rotulo}.`);
  }
  return valor.trim();
}

export function textoOpcional(corpo: unknown, campo: string): string | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  return typeof valor === 'string' && valor.trim() ? valor.trim() : undefined;
}

/** Lê um inteiro >= minimo do corpo. Devolve undefined se o campo não veio. */
export function inteiroOpcional(corpo: unknown, campo: string, rotulo: string, minimo = 0): number | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < minimo) {
    throw new BadRequestException(`${rotulo} deve ser um número inteiro a partir de ${minimo}.`);
  }
  return valor;
}

export function inteiroObrigatorio(corpo: unknown, campo: string, rotulo: string, minimo = 0): number {
  const valor = inteiroOpcional(corpo, campo, rotulo, minimo);
  if (valor === undefined) throw new BadRequestException(`Informe ${rotulo.toLowerCase()}.`);
  return valor;
}

export function booleanoOpcional(corpo: unknown, campo: string): boolean | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (valor === undefined || valor === null) return undefined;
  if (typeof valor !== 'boolean') throw new BadRequestException(`O campo ${campo} deve ser verdadeiro ou falso.`);
  return valor;
}

/** Texto que pode ser apagado: string vazia ou null viram null; ausente vira undefined. */
export function textoAnulavel(corpo: unknown, campo: string): string | null | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== 'string') throw new BadRequestException(`O campo ${campo} deve ser texto.`);
  return valor.trim() || null;
}

/**
 * Foto que pode ser apagada: uma enviada pelo app (/imagens/<id>) ou um link https.
 * null ou vazio apaga; ausente vira undefined.
 */
export function fotoAnulavel(corpo: unknown, campo: string): string | null | undefined {
  const valor = textoAnulavel(corpo, campo);
  if (!valor) return valor;
  if (/^\/imagens\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(valor)) return valor;
  if (/^https:\/\/\S+$/.test(valor)) return valor;
  throw new BadRequestException('Foto inválida. Envie a foto pelo app ou use um link https://');
}

export function idValido(id: string | null | undefined): boolean {
  return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** Inteiro que pode ser apagado: null vira null; ausente vira undefined. */
export function inteiroAnulavel(corpo: unknown, campo: string, rotulo: string, minimo = 0): number | null | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.[campo];
  if (valor === null) return null;
  return inteiroOpcional(corpo, campo, rotulo, minimo);
}

/** Ponto no mapa (latitude e longitude juntas). Ausente ou null vira null. */
export function pontoOpcional(corpo: unknown): { latitude: number; longitude: number } | null {
  const c = corpo as Record<string, unknown> | null | undefined;
  const lat = c?.latitude;
  const lng = c?.longitude;
  if ((lat === undefined || lat === null) && (lng === undefined || lng === null)) return null;
  if (typeof lat !== 'number' || typeof lng !== 'number' || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new BadRequestException('Ponto do mapa inválido.');
  }
  return { latitude: lat, longitude: lng };
}

/** CPF para a nota fiscal (opcional), só com os dígitos. */
export function lerCpf(corpo: unknown): string | undefined {
  const texto = textoOpcional(corpo, 'cpf');
  if (!texto) return undefined;
  const cpf = normalizarCpf(texto);
  if (!cpf) throw new BadRequestException('CPF inválido. Confira os números.');
  return cpf;
}
