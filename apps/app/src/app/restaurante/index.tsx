import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { AtivarAvisos } from '@/components/ativar-avisos';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { avisar } from '@/lib/avisar';
import { api, type Area, ErroApi, type MeuRestaurante, type Pedido, ROTULO_CARGO } from '@/lib/api';
import { formatarData } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';

type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'sem-restaurante' }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'ok'; restaurante: MeuRestaurante };

export default function MeuRestauranteTela() {
  const { token } = useExigirLogin();
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });
  const souEntregador =
    estado.tipo === 'ok' && !estado.restaurante.acesso.dono && estado.restaurante.acesso.areas.includes('entregas');
  const entregasPendentes = useEntregasPendentes(souEntregador ? token : null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<MeuRestaurante>('/restaurantes/meu', { token })
        .then((restaurante) => {
          // Quem só tem o painel da cozinha vai direto para ele: é a tela de trabalho dessa pessoa.
          const { acesso } = restaurante;
          if (!acesso.dono && acesso.areas.length === 1 && acesso.areas[0] === 'cozinha') {
            router.replace('/restaurante/cozinha');
            return;
          }
          setEstado({ tipo: 'ok', restaurante });
        })
        .catch((e) => {
          if (e instanceof ErroApi && e.status === 404) setEstado({ tipo: 'sem-restaurante' });
          else
            setEstado({
              tipo: 'erro',
              mensagem: e instanceof ErroApi ? e.message : 'Algo deu errado.',
            });
        });
    }, [token]),
  );

  if (estado.tipo === 'carregando') {
    return (
      <Tela>
        <ActivityIndicator />
      </Tela>
    );
  }

  if (estado.tipo === 'erro') {
    return (
      <Tela>
        <Erro mensagem={estado.mensagem} />
      </Tela>
    );
  }

  if (estado.tipo === 'sem-restaurante') {
    return (
      <Tela>
        <ThemedText type="subtitle">Você ainda não tem um restaurante</ThemedText>
        <ThemedText themeColor="textSecondary">
          Cadastre sua loja para receber pedidos de delivery e da mesa. São 30 dias grátis; depois, R$ 89,00 por mês.
        </ThemedText>
        <Botao titulo="Cadastrar restaurante" onPress={() => router.push('/restaurante/cadastro')} />
      </Tela>
    );
  }

  const { restaurante } = estado;
  const aprovado = restaurante.situacao === 'aprovado';
  const { acesso } = restaurante;
  const atalhos = [
    // Com o acesso "Minhas entregas" (padrão da função Entregador), as entregas dele vêm primeiro.
    ...(!acesso.dono && acesso.areas.includes('entregas') ? [MINHAS_ENTREGAS] : []),
    // Com o cardápio manual nas mesas, o garçom faz o pedido pelo celular e escolhe a mesa.
    ...(restaurante.atendeMesas && restaurante.cardapioMesa === 'manual' && acesso.areas.includes('mesas') ? [FAZER_PEDIDO] : []),
    // Balcão e delivery: quem atende ou cuida do caixa lança a venda de quem pede na loja.
    ...(restaurante.atendeBalcao && (acesso.areas.includes('mesas') || acesso.areas.includes('caixa'))
      ? [VENDA_NO_BALCAO]
      : []),
    // O garçom vê as comissões dele quando o restaurante trabalha com comissão.
    ...(!acesso.dono && acesso.cargo === 'garcom' && restaurante.comissaoGarcons ? [MINHAS_COMISSOES] : []),
    ...ATALHOS.filter((a) => (a.area ? acesso.areas.includes(a.area) : acesso.dono))
      // Sem atendimento nas mesas, elas saem do painel.
      .filter((a) => restaurante.atendeMesas || a.area !== 'mesas')
      .map((a) =>
        !restaurante.atendeMesas && a.dicaSemMesas
          ? { ...a, dica: restaurante.atendeBalcao ? (a.dicaBalcao ?? a.dicaSemMesas) : a.dicaSemMesas }
          : a,
      ),
  ];
  return (
    <Tela>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
        {restaurante.logoUrl ? (
          <Miniatura url={restaurante.logoUrl} rotulo={restaurante.nome} tamanho={56} redonda />
        ) : null}
        <ThemedText type="subtitle" style={{ flex: 1 }}>
          {restaurante.nome}
        </ThemedText>
      </View>
      {acesso.dono ? null : (
        <ThemedText themeColor="textSecondary">
          Olá, {acesso.nome?.split(' ')[0]}! Você entrou como{' '}
          {acesso.cargo ? ROTULO_CARGO[acesso.cargo] : 'profissional'}.
        </ThemedText>
      )}
      {acesso.dono || acesso.areas.includes('pedidos') || acesso.areas.includes('cozinha') ? (
        <AtivarAvisos
          texto={`Ative os avisos para ouvir um alerta e ver uma notificação a cada pedido novo de ${
            restaurante.atendeMesas
              ? 'delivery, retirada ou mesa'
              : restaurante.atendeBalcao
                ? 'delivery, retirada ou balcão'
                : 'delivery ou retirada'
          }.`}
        />
      ) : null}
      {aprovado ? null : <SituacaoCadastro situacao={restaurante.situacao} />}
      {acesso.dono ? <SituacaoAssinatura assinatura={restaurante.assinatura} /> : null}
      {aprovado && acesso.areas.includes('loja') ? (
        <AbrirLoja
          restaurante={restaurante}
          aoMudar={(r) => setEstado({ tipo: 'ok', restaurante: { ...restaurante, ...r } })}
        />
      ) : null}
      {aprovado && acesso.dono && !restaurante.recebeOnline && !restaurante.recebeNaEntrega ? (
        <Cartao>
          <ThemedText type="smallBold">Escolha as formas de pagamento</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Nenhuma está marcada, e o cliente ainda não consegue fechar pedidos de entrega e retirada.
          </ThemedText>
          <Botao titulo="Escolher agora" onPress={() => router.push('/restaurante/recebimento')} />
        </Cartao>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {atalhos.map((a) => (
          <Atalho key={a.titulo} {...a} selo={a === MINHAS_ENTREGAS ? entregasPendentes : undefined} />
        ))}
      </View>
      {atalhos.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          {!restaurante.atendeMesas && acesso.areas.includes('mesas')
            ? 'O restaurante está trabalhando somente com delivery, sem atendimento nas mesas.'
            : 'Sua função ainda não tem acesso a nenhuma parte do painel. Fale com o dono do restaurante.'}
        </ThemedText>
      ) : null}
    </Tela>
  );
}

/** Ícones do painel. "area" diz qual permissão o profissional precisa; sem área, é só do dono.
 * Cada atalho tem um ícone desenhado e uma cor própria, para achar de relance. */
type Atalho = {
  icone: keyof typeof Ionicons.glyphMap;
  cor: string;
  titulo: string;
  dica: string;
  /** Texto usado quando a loja não atende nas mesas. */
  dicaSemMesas?: string;
  /** Texto usado no modo Balcão e delivery, se for diferente. */
  dicaBalcao?: string;
  rota: Href;
  area: Area | null;
};

const ATALHOS: Atalho[] = [
  {
    icone: 'receipt-outline',
    cor: '#E8590C',
    titulo: 'Acompanhar pedidos',
    dica: 'Delivery, retirada e mesa',
    dicaSemMesas: 'Delivery e retirada',
    dicaBalcao: 'Delivery, retirada e balcão',
    rota: '/restaurante/pedidos',
    area: 'pedidos',
  },
  {
    icone: 'flame-outline',
    cor: '#C92A2A',
    titulo: 'Cozinha',
    dica: 'Pedidos a produzir e em produção',
    rota: '/restaurante/cozinha',
    area: 'cozinha',
  },
  {
    icone: 'bicycle-outline',
    cor: '#F08C00',
    titulo: 'Entregas',
    dica: 'Todas as entregas e cada entregador',
    rota: '/restaurante/entregas',
    area: null,
  },
  {
    icone: 'cash-outline',
    cor: '#087F5B',
    titulo: 'Caixa',
    dica: 'Comandas para receber e fechar',
    rota: '/restaurante/caixa',
    area: 'caixa',
  },
  {
    icone: 'restaurant-outline',
    cor: '#D6336C',
    titulo: 'Cardápio',
    dica: 'Produtos, fotos e preços',
    rota: '/restaurante/cardapio',
    area: 'cardapio',
  },
  {
    icone: 'gift-outline',
    cor: '#C2255C',
    titulo: 'Fidelidade',
    dica: 'Compre e ganhe: brindes por produto',
    rota: '/restaurante/fidelidade',
    // Só o dono: o programa de fidelidade não aparece para os profissionais.
    area: null,
  },
  {
    icone: 'people-outline',
    cor: '#7048E8',
    titulo: 'Profissionais',
    dica: 'Equipe e entregadores',
    rota: '/restaurante/funcionarios',
    area: null,
  },
  {
    icone: 'person-circle-outline',
    cor: '#1C7ED6',
    titulo: 'Clientes',
    dica: 'Quem já pediu e o total',
    rota: '/restaurante/clientes',
    area: 'clientes',
  },
  {
    icone: 'wallet-outline',
    cor: '#E03131',
    titulo: 'Despesas',
    dica: 'Aluguel, folha, contas',
    rota: '/restaurante/despesas',
    area: 'relatorios',
  },
  {
    icone: 'cube-outline',
    cor: '#9C6B30',
    titulo: 'Fornecedores',
    dica: 'Nome, CNPJ e telefone',
    rota: '/restaurante/fornecedores',
    area: 'relatorios',
  },
  {
    icone: 'close-circle-outline',
    cor: '#A61E4D',
    titulo: 'Cancelados e excluídos',
    dica: 'O motivo, quem fez e quando',
    rota: '/restaurante/cancelados',
    // Só o dono: é a conferência dele sobre o que a equipe cancelou.
    area: null,
  },
  {
    icone: 'folder-open-outline',
    cor: '#5F3DC4',
    titulo: 'Documentação',
    dica: 'Alvará, contratos e outros arquivos',
    rota: '/restaurante/documentos',
    area: null,
  },
  {
    icone: 'storefront-outline',
    cor: '#0C8599',
    titulo: 'Minha loja',
    dica: 'Dados, horários, taxa e mesas',
    dicaSemMesas: 'Dados, horários e taxa',
    rota: '/restaurante/loja',
    area: 'loja',
  },
  {
    icone: 'card-outline',
    cor: '#1971C2',
    titulo: 'Receber pelo app',
    dica: 'Pix e cartão direto na sua conta',
    rota: '/restaurante/recebimento',
    area: null,
  },
  {
    icone: 'bar-chart-outline',
    cor: '#2F9E44',
    titulo: 'Relatórios financeiros',
    dica: 'Vendas, lucro e comissões',
    rota: '/restaurante/metricas',
    area: 'relatorios',
  },
  {
    icone: 'star-outline',
    cor: '#F59F00',
    titulo: 'Avaliações',
    dica: 'Notas e comentários dos clientes',
    rota: '/restaurante/avaliacoes',
    area: 'relatorios',
  },
  {
    icone: 'qr-code-outline',
    cor: '#495057',
    titulo: 'Mesas',
    dica: 'Contas abertas e garçom da mesa',
    rota: '/restaurante/mesas',
    area: 'mesas',
  },
];

const FAZER_PEDIDO: Atalho = {
  icone: 'create-outline',
  cor: '#F76707',
  titulo: 'Fazer pedido',
  dica: 'Escolha a mesa e lance o pedido',
  rota: '/restaurante/fazer-pedido',
  area: 'mesas',
};

const VENDA_NO_BALCAO: Atalho = {
  icone: 'basket-outline',
  cor: '#F76707',
  titulo: 'Venda no balcão',
  dica: 'Lance o pedido de quem está na loja',
  rota: '/restaurante/venda-balcao',
  area: null,
};

const MINHAS_COMISSOES: Atalho = {
  icone: 'cash-outline',
  cor: '#2F9E44',
  titulo: 'Minhas comissões',
  dica: 'Cada comissão e o total a receber',
  rota: '/restaurante/comissoes',
  area: null,
};

const MINHAS_ENTREGAS: Atalho = {
  icone: 'bicycle-outline',
  cor: '#F08C00',
  titulo: 'Minhas entregas',
  dica: 'As entregas escolhidas para você',
  rota: '/entregador',
  area: 'entregas',
};

function Atalho({ icone, cor, titulo, dica, rota, selo }: Atalho & { selo?: number }) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulo}
      onPress={() => router.push(rota)}
      style={({ pressed }) => ({
        width: '48%',
        flexGrow: 1,
        minHeight: 124,
        padding: Spacing.three,
        gap: Spacing.one,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: tema.border,
        backgroundColor: pressed ? tema.backgroundElement : tema.background,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}>
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: cor + '1F',
          marginBottom: Spacing.one,
        }}>
        <Ionicons name={icone} size={26} color={cor} />
        {selo ? (
          <View
            accessibilityLabel={`${selo} ${selo === 1 ? 'entrega' : 'entregas'} para fazer`}
            style={{
              position: 'absolute',
              top: -6,
              right: -6,
              minWidth: 22,
              height: 22,
              borderRadius: 11,
              paddingHorizontal: 5,
              backgroundColor: '#E03131',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <ThemedText type="smallBold" style={{ color: '#ffffff', fontSize: 12, lineHeight: 16 }}>
              {selo}
            </ThemedText>
          </View>
        ) : null}
      </View>
      <ThemedText type="smallBold">{titulo}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {dica}
      </ThemedText>
    </Pressable>
  );
}

/**
 * Para o profissional com a função Entregador: quantas entregas o restaurante mandou para ele e ainda não
 * foram feitas. Avisa a cada entrega nova enquanto o painel está aberto.
 */
function useEntregasPendentes(token: string | null) {
  const [ids, setIds] = useState<string[] | null>(null);
  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const lista = await api<Pedido[]>('/entregador/entregas', { token });
      const agora = lista.filter((e) => e.status === 'em_rota');
      setIds((antes) => {
        if (antes) {
          for (const e of agora) {
            if (!antes.includes(e.id))
              avisar(`Nova entrega #${e.numero}`, e.enderecoEntrega ?? 'Veja em Minhas entregas');
          }
        }
        return agora.map((e) => e.id);
      });
    } catch {
      // O contador só some; o painel continua normal.
    }
  }, [token]);
  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );
  useIntervalo(carregar, 15000, !!token);
  return ids?.length ?? 0;
}

/** Abrir e fechar a loja fica à mão, na tela inicial. */
function AbrirLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const tema = useTheme();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function alternar() {
    setErro(null);
    setOcupado(true);
    try {
      aoMudar(
        await api<MeuRestaurante>('/restaurantes/meu', {
          metodo: 'PATCH',
          token,
          corpo: { aberto: !restaurante.aberto },
        }),
      );
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Cartao>
      <ThemedText type="smallBold" style={{ color: restaurante.aberto ? tema.success : tema.textSecondary }}>
        {restaurante.aberto ? 'Loja aberta, recebendo pedidos' : 'Loja fechada'}
      </ThemedText>
      <Botao
        titulo={restaurante.aberto ? 'Fechar a loja' : 'Abrir a loja'}
        variante={restaurante.aberto ? 'secundario' : 'primario'}
        carregando={ocupado}
        onPress={alternar}
      />
      <Erro mensagem={erro} />
    </Cartao>
  );
}

function SituacaoCadastro({ situacao }: { situacao: MeuRestaurante['situacao'] }) {
  const tema = useTheme();
  const textos = {
    pendente: {
      titulo: 'Cadastro em análise',
      texto: 'Nossa equipe está conferindo seus dados.',
      cor: tema.textSecondary,
    },
    aprovado: {
      titulo: 'Cadastro aprovado',
      texto: 'Sua loja está liberada no PedeAí.',
      cor: tema.success,
    },
    recusado: {
      titulo: 'Cadastro recusado',
      texto: 'Fale com o suporte do PedeAí para saber o motivo.',
      cor: tema.danger,
    },
  } as const;
  const { titulo, texto, cor } = textos[situacao];
  return (
    <Cartao>
      <ThemedText type="smallBold" style={{ color: cor }}>
        {titulo}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {texto}
      </ThemedText>
    </Cartao>
  );
}

function SituacaoAssinatura({ assinatura }: { assinatura: MeuRestaurante['assinatura'] }) {
  const tema = useTheme();
  const { status, precoMensal, diasRestantesDeTeste, fimDoTeste } = assinatura;
  if (status === 'aguardando_aprovacao') return null;

  const textos = {
    teste: {
      titulo: `Teste grátis: ${diasRestantesDeTeste} ${diasRestantesDeTeste === 1 ? 'dia restante' : 'dias restantes'}`,
      texto: fimDoTeste
        ? `Seu teste vai até ${formatarData(fimDoTeste)}. Depois, a assinatura de ${precoMensal} por mês é necessária para continuar vendendo.`
        : '',
      cor: tema.primary,
    },
    ativa: {
      titulo: 'Assinatura ativa',
      texto: `Plano de ${precoMensal} por mês.`,
      cor: tema.success,
    },
    carencia: {
      titulo: 'Pagamento pendente',
      texto: 'Sua mensalidade não foi paga. A loja será bloqueada em até 3 dias.',
      cor: tema.danger,
    },
    bloqueada: {
      titulo: 'Loja bloqueada',
      texto: `Assine o plano de ${precoMensal} por mês para voltar a vender.`,
      cor: tema.danger,
    },
  } as const;
  const { titulo, texto, cor } = textos[status];
  return (
    <Cartao>
      <ThemedText type="smallBold" style={{ color: cor }}>
        {titulo}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {texto}
      </ThemedText>
    </Cartao>
  );
}
