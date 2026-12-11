import { useState } from 'react';
import { ActivityIndicator, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Area,
  AREAS,
  type Cargo,
  ErroApi,
  type FuncaoCriada,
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
        Crie as funções da sua equipe e marque o que cada uma pode acessar no painel. Depois, em Profissionais, escolha a
        função de cada pessoa e, se precisar, acessos diferentes só para ela. Só você cria funções e muda os acessos.
      </ThemedText>
      {restaurante.acesso.dono ? (
        <FuncoesEAcessos restaurante={restaurante} aoMudar={aoMudar} />
      ) : (
        <Erro mensagem="Só o dono do restaurante pode mudar as funções e os acessos." />
      )}
    </Tela>
  );
}

type Props = { restaurante: MeuRestaurante; aoMudar: (r: Partial<MeuRestaurante>) => void };

/** "garcom", "criada:<id>" ou "nova". */
type Escolha = Cargo | `criada:${string}` | 'nova';

const PADRAO = Object.entries(ROTULO_CARGO).map(([valor, rotulo]) => ({ valor: valor as Escolha, rotulo }));

function FuncoesEAcessos({ restaurante, aoMudar }: Props) {
  const { token } = useSessao();
  const [escolha, setEscolha] = useState<Escolha>(restaurante.funcoes[0] ? `criada:${restaurante.funcoes[0].id}` : 'nova');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const funcoes = restaurante.funcoes;
  const criada = escolha.startsWith('criada:') ? funcoes.find((f) => `criada:${f.id}` === escolha) : undefined;

  /** Manda a lista inteira de funções criadas; devolve a lista salva, ou null se deu erro. */
  async function salvarFuncoes(lista: Partial<FuncaoCriada>[], antes = funcoes): Promise<FuncaoCriada[] | null> {
    setErro(null);
    setOcupado(true);
    try {
      const r = await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { funcoes: lista } });
      aoMudar({ funcoes: r.funcoes });
      return r.funcoes;
    } catch (e) {
      aoMudar({ funcoes: antes });
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function mudarPadrao(cargo: Cargo, novas: Area[]) {
    setErro(null);
    const antes = restaurante.permissoesCargos;
    aoMudar({ permissoesCargos: { ...antes, [cargo]: novas } });
    try {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { permissoesCargos: { [cargo]: novas } } });
    } catch (e) {
      aoMudar({ permissoesCargos: antes });
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  async function mudarCriada(f: FuncaoCriada, mudancas: Partial<FuncaoCriada>) {
    const lista = funcoes.map((x) => (x.id === f.id ? { ...x, ...mudancas } : x));
    aoMudar({ funcoes: lista });
    await salvarFuncoes(lista, funcoes);
  }

  async function criar(nome: string, areas: Area[]) {
    const lista = await salvarFuncoes([...funcoes, { nome, areas }]);
    const nova = lista?.find((f) => f.nome === nome);
    if (nova) setEscolha(`criada:${nova.id}`);
    return !!lista;
  }

  async function excluir(f: FuncaoCriada) {
    const lista = await salvarFuncoes(funcoes.filter((x) => x.id !== f.id));
    if (lista) setEscolha(lista[0] ? `criada:${lista[0].id}` : 'nova');
  }

  return (
    <>
      <Cartao>
        <ThemedText type="smallBold">Suas funções</ThemedText>
        <Pilulas
          opcoes={[
            ...funcoes.map((f) => ({ valor: `criada:${f.id}` as Escolha, rotulo: f.nome })),
            { valor: 'nova' as Escolha, rotulo: '+ Nova função' },
          ]}
          valor={escolha}
          aoEscolher={(e) => {
            setErro(null);
            setEscolha(e);
          }}
        />
        <ThemedText type="smallBold">Funções prontas do PedeAí</ThemedText>
        <Pilulas
          opcoes={PADRAO}
          valor={escolha}
          aoEscolher={(e) => {
            setErro(null);
            setEscolha(e);
          }}
        />
      </Cartao>

      {escolha === 'nova' ? (
        <NovaFuncao key="nova" ocupado={ocupado} aoCriar={criar} />
      ) : criada ? (
        <EditarFuncao
          key={criada.id}
          funcao={criada}
          ocupado={ocupado}
          aoMudar={(m) => mudarCriada(criada, m)}
          aoExcluir={() => excluir(criada)}
        />
      ) : escolha in ROTULO_CARGO ? (
        <Cartao>
          <ThemedText type="smallBold">{ROTULO_CARGO[escolha as Cargo]}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Função pronta do PedeAí: você escolhe os acessos, mas não muda o nome nem exclui.
          </ThemedText>
          <ChavesDeAcesso
            nome={ROTULO_CARGO[escolha as Cargo]}
            areas={restaurante.permissoesCargos[escolha as Cargo] ?? []}
            aoMudar={(areas) => mudarPadrao(escolha as Cargo, areas)}
          />
        </Cartao>
      ) : null}
      <Erro mensagem={erro} />
    </>
  );
}

function NovaFuncao({ ocupado, aoCriar }: { ocupado: boolean; aoCriar: (nome: string, areas: Area[]) => Promise<boolean> }) {
  const [nome, setNome] = useState('');
  const [areas, setAreas] = useState<Area[]>(['pedidos']);
  return (
    <Cartao>
      <ThemedText type="smallBold">Nova função</ThemedText>
      <Campo
        rotulo="Nome da função"
        placeholder="Ex.: Barman, Recepcionista, Chapeiro"
        value={nome}
        onChangeText={setNome}
        autoCapitalize="words"
      />
      <ThemedText type="small" themeColor="textSecondary">
        Marque o que essa função pode acessar no painel:
      </ThemedText>
      <ChavesDeAcesso nome={nome || 'Nova função'} areas={areas} aoMudar={setAreas} />
      <Botao
        titulo="Criar função"
        carregando={ocupado}
        desativado={!nome.trim()}
        onPress={async () => {
          if (await aoCriar(nome.trim(), areas)) {
            setNome('');
            setAreas(['pedidos']);
          }
        }}
      />
    </Cartao>
  );
}

function EditarFuncao({
  funcao,
  ocupado,
  aoMudar,
  aoExcluir,
}: {
  funcao: FuncaoCriada;
  ocupado: boolean;
  aoMudar: (m: Partial<FuncaoCriada>) => void;
  aoExcluir: () => void;
}) {
  const tema = useTheme();
  const [nome, setNome] = useState(funcao.nome);
  const [excluindo, setExcluindo] = useState(false);
  return (
    <Cartao>
      <Campo rotulo="Nome da função" value={nome} onChangeText={setNome} autoCapitalize="words" />
      {nome.trim() && nome.trim() !== funcao.nome ? (
        <Botao titulo="Salvar nome" carregando={ocupado} onPress={() => aoMudar({ nome: nome.trim() })} />
      ) : null}
      <ThemedText type="small" themeColor="textSecondary">
        O que {funcao.nome} pode acessar no painel (salva na hora):
      </ThemedText>
      <ChavesDeAcesso nome={funcao.nome} areas={funcao.areas} aoMudar={(areas) => aoMudar({ areas })} />
      {excluindo ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="smallBold" style={{ color: tema.danger }}>
            Excluir a função {funcao.nome}?
          </ThemedText>
          <ThemedText type="small">Se alguém da equipe estiver com essa função, troque a função dele antes.</ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao titulo="Cancelar" variante="secundario" onPress={() => setExcluindo(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Botao titulo="Sim, excluir" carregando={ocupado} onPress={aoExcluir} />
            </View>
          </View>
        </View>
      ) : (
        <Botao titulo="Excluir função" variante="secundario" onPress={() => setExcluindo(true)} />
      )}
    </Cartao>
  );
}

function ChavesDeAcesso({ nome, areas, aoMudar }: { nome: string; areas: Area[]; aoMudar: (areas: Area[]) => void }) {
  const tema = useTheme();
  return (
    <>
      {AREAS.map((area) => (
        <View key={area} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <ThemedText type="small" style={{ flex: 1 }}>
            {ROTULO_AREA[area]}
          </ThemedText>
          <Switch
            accessibilityLabel={`${nome}: ${ROTULO_AREA[area]}`}
            value={areas.includes(area)}
            onValueChange={(v) => aoMudar(v ? [...areas, area] : areas.filter((a) => a !== area))}
            trackColor={{ true: tema.primary, false: tema.border }}
            thumbColor="#ffffff"
          />
        </View>
      ))}
    </>
  );
}
