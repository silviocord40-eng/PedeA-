import { BadRequestException } from '@nestjs/common';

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
