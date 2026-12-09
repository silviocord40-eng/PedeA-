import { BadRequestException } from '@nestjs/common';

/** Um período de atendimento num dia da semana. dia: 0 = domingo ... 6 = sábado. */
export interface Horario {
  dia: number;
  abre: string;
  fecha: string;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/**
 * Lê os horários de atendimento. Cada dia pode ter até 3 períodos (ex.: almoço e jantar).
 * "fecha" menor que "abre" vale como depois da meia-noite (ex.: 18:00 às 02:00).
 */
export function lerHorarios(corpo: unknown): Horario[] | undefined {
  const valor = (corpo as Record<string, unknown> | null | undefined)?.horarios;
  if (valor === undefined) return undefined;
  if (!Array.isArray(valor)) throw new BadRequestException('Horários inválidos.');
  const lista = valor.map((h) => {
    const { dia, abre, fecha } = (h ?? {}) as Record<string, unknown>;
    if (typeof dia !== 'number' || !Number.isInteger(dia) || dia < 0 || dia > 6) {
      throw new BadRequestException('Dia da semana inválido.');
    }
    if (typeof abre !== 'string' || typeof fecha !== 'string' || !HORA.test(abre) || !HORA.test(fecha)) {
      throw new BadRequestException(`Horário inválido na ${DIAS[dia]}. Use o formato 11:00.`);
    }
    if (abre === fecha) throw new BadRequestException(`Na ${DIAS[dia]}, a hora de abrir e de fechar são iguais.`);
    return { dia, abre, fecha };
  });
  for (let d = 0; d < 7; d++) {
    if (lista.filter((h) => h.dia === d).length > 3) {
      throw new BadRequestException(`Use no máximo 3 horários na ${DIAS[d]}.`);
    }
  }
  return lista.sort((a, b) => a.dia - b.dia || a.abre.localeCompare(b.abre));
}
