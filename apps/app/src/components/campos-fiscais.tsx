import { View } from 'react-native';

import { Campo } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { CodigosFiscais } from '@/lib/api';

/** O que está digitado em cada campo. */
export type Codigos = Record<keyof CodigosFiscais, string>;
export const SEM_CODIGOS: Codigos = { ncm: '', cfop: '', csosn: '', cest: '', origem: '' };

export const textosDosCodigos = (c: Partial<CodigosFiscais>): Codigos => ({
  ncm: c.ncm ?? '',
  cfop: c.cfop ?? '',
  csosn: c.csosn ?? '',
  cest: c.cest ?? '',
  origem: c.origem ?? '',
});

/** Vazio vira null: apaga o código (no produto, volta a valer o padrão da loja). */
export const codigosParaEnviar = (c: Codigos): CodigosFiscais =>
  Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.trim() || null])) as unknown as CodigosFiscais;

const CAMPOS: { campo: keyof CodigosFiscais; rotulo: string; digitos: number; exemplo: string }[][] = [
  [
    { campo: 'ncm', rotulo: 'NCM', digitos: 8, exemplo: '8 números' },
    { campo: 'cfop', rotulo: 'CFOP', digitos: 4, exemplo: '4 números' },
  ],
  [
    { campo: 'csosn', rotulo: 'CSOSN', digitos: 3, exemplo: '3 números' },
    { campo: 'cest', rotulo: 'CEST (se houver)', digitos: 7, exemplo: '7 números' },
  ],
  [{ campo: 'origem', rotulo: 'Origem', digitos: 1, exemplo: '0 = nacional' }],
];

/** Códigos de imposto, no padrão da loja ou num produto. */
export function CamposFiscais({ valor, aoMudar }: { valor: Codigos; aoMudar: (c: Codigos) => void }) {
  return (
    <View style={{ gap: Spacing.two }}>
      {CAMPOS.map((linha) => (
        <View key={linha[0]!.campo} style={{ flexDirection: 'row', gap: Spacing.two }}>
          {linha.map(({ campo, rotulo, digitos, exemplo }) => (
            <View key={campo} style={{ flex: 1 }}>
              <Campo
                rotulo={rotulo}
                placeholder={exemplo}
                keyboardType="number-pad"
                value={valor[campo]}
                onChangeText={(v) => aoMudar({ ...valor, [campo]: v.replace(/\D/g, '').slice(0, digitos) })}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
