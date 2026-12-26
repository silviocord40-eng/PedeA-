import { describe, expect, it } from 'vitest';
import { bloqueadoAte, horarioDeBloqueioValido } from './bloqueio.js';

/** Horário de Brasília. 26/12/2026 é um sábado. */
const em = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-03:00`);

describe('bloqueio de profissional', () => {
  it('pontual: vale do início até o fim, sem contar o fim', () => {
    const consulta = [{ inicio: em('2026-12-26', '14:00'), fim: em('2026-12-26', '16:00') }];
    expect(bloqueadoAte(consulta, em('2026-12-26', '13:59'))).toBeNull();
    expect(bloqueadoAte(consulta, em('2026-12-26', '14:00'))).toEqual(em('2026-12-26', '16:00'));
    expect(bloqueadoAte(consulta, em('2026-12-26', '16:00'))).toBeNull();
  });

  it('recorrente: só no dia da semana escolhido, no horário de Brasília', () => {
    const almoco = [{ dia: 6, de: '21:30', ate: '22:30' }];
    expect(bloqueadoAte(almoco, em('2026-12-26', '22:00'))).toEqual(em('2026-12-26', '22:30'));
    expect(bloqueadoAte(almoco, em('2026-12-27', '22:00'))).toBeNull();
  });

  it('recorrente que passa da meia-noite termina no dia seguinte', () => {
    const noite = [{ dia: 6, de: '22:00', ate: '02:00' }];
    expect(bloqueadoAte(noite, em('2026-12-27', '01:00'))).toEqual(em('2026-12-27', '02:00'));
    expect(bloqueadoAte(noite, em('2026-12-26', '01:00'))).toBeNull();
  });

  it('folga de dias seguidos conta como uma só', () => {
    const folga = [6, 0].map((dia) => ({ dia, de: '00:00', ate: '00:00' }));
    expect(bloqueadoAte(folga, em('2026-12-26', '10:00'))).toEqual(em('2026-12-28', '00:00'));
    const semana = [0, 1, 2, 3, 4, 5, 6].map((dia) => ({ dia, de: '00:00', ate: '00:00' }));
    expect(bloqueadoAte(semana, em('2026-12-26', '10:00'))).not.toBeNull();
  });

  it('confere as horas do bloqueio recorrente', () => {
    expect(horarioDeBloqueioValido('12:00', '13:00')).toBe(true);
    expect(horarioDeBloqueioValido('00:00', '00:00')).toBe(true);
    expect(horarioDeBloqueioValido('12:00', '12:00')).toBe(false);
    expect(horarioDeBloqueioValido('25:00', '13:00')).toBe(false);
  });
});
