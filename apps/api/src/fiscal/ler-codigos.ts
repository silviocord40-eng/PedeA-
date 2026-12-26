import { BadRequestException } from '@nestjs/common';
import { CAMPOS_FISCAIS, CodigoFiscalInvalidoError, type CodigosFiscais, lerCodigoFiscal } from '@pedeai/shared';
import { textoAnulavel } from '../comum/validar.js';

/** Códigos de imposto do corpo: ausente não muda; vazio ou null apaga. */
export function lerCodigos(corpo: unknown): Partial<CodigosFiscais> {
  const codigos: Partial<CodigosFiscais> = {};
  for (const campo of CAMPOS_FISCAIS) {
    const valor = textoAnulavel(corpo, campo);
    if (valor === undefined) continue;
    try {
      codigos[campo] = valor === null ? null : lerCodigoFiscal(campo, valor);
    } catch (e) {
      if (e instanceof CodigoFiscalInvalidoError) throw new BadRequestException(e.message);
      throw e;
    }
  }
  return codigos;
}
