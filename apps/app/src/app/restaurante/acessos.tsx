import { useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Area,
  AREAS,
  type Cargo,
  ErroApi,
  type MeuRestaurante,
  ROTULO_AREA,
  ROTULO_CARGO,
} from '@/lib/api';
import { useSessao } from '@/lib/sessao';
import { useMeuRestaurante } from '@/lib/use-meu-restaurante';

/** Ícone "Funções e acessos" do painel. Só o dono abre (a API também só deixa o dono mudar). */
export default function AcessosTela() {
  const { restaurante, aoMudar, erro } = useMeuRestaurante();
  if (!restaurante) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }
  return (
    <Tela>
      <ThemedText type="subtitle">Funções e acessos</ThemedText>
      <ThemedText themeColor="textSecondary">
        Escolha a função e marque o que ela pode acessar no painel. Cadastrar profissionais e mudar os acessos é só com
        você.
      </ThemedText>
      {restaurante.acesso.dono ? (
        <AcessosPorFuncao restaurante={restaurante} aoMudar={aoMudar} />
      ) : (
        <Erro mensagem="Só o dono do restaurante pode mudar os acessos." />
      )}
    </Tela>
  );
}

type Props = { restaurante: MeuRestaurante; aoMudar: (r: Partial<MeuRestaurante>) => void };

const CARGOS = Object.entries(ROTULO_CARGO).map(([valor, rotulo]) => ({ valor: valor as Cargo, rotulo }));

/** O dono escolhe o que cada função pode acessar no painel. Salva a cada chave. */
function AcessosPorFuncao({ restaurante, aoMudar }: Props) {
  const { token } = useSessao();
  const tema = useTheme();
  const [cargo, setCargo] = useState<Cargo>('garcom');
  const [erro, setErro] = useState<string | null>(null);
  const permissoes = restaurante.permissoesCargos;
  const areas = permissoes[cargo] ?? [];

  async function mudar(novas: Area[]) {
    setErro(null);
    const antes = permissoes;
    aoMudar({ permissoesCargos: { ...permissoes, [cargo]: novas } });
    try {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { permissoesCargos: { [cargo]: novas } } });
    } catch (e) {
      aoMudar({ permissoesCargos: antes });
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  return (
    <Cartao>
      <Pilulas opcoes={CARGOS} valor={cargo} aoEscolher={setCargo} />
      {AREAS.map((area) => {
        const ligado = areas.includes(area);
        return (
          <View key={area} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <ThemedText type="small" style={{ flex: 1 }}>
              {ROTULO_AREA[area]}
            </ThemedText>
            <Switch
              accessibilityLabel={`${ROTULO_CARGO[cargo]}: ${ROTULO_AREA[area]}`}
              value={ligado}
              onValueChange={(v) => mudar(v ? [...areas, area] : areas.filter((a) => a !== area))}
              trackColor={{ true: tema.primary, false: tema.border }}
              thumbColor="#ffffff"
            />
          </View>
        );
      })}
      <Erro mensagem={erro} />
    </Cartao>
  );
}
