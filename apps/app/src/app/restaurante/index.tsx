import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { Miniatura } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { formatarData } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'sem-restaurante' }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'ok'; restaurante: MeuRestaurante };

export default function MeuRestauranteTela() {
  const { token } = useExigirLogin();
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' });

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<MeuRestaurante>('/restaurantes/meu', { token })
        .then((restaurante) => setEstado({ tipo: 'ok', restaurante }))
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
      {aprovado ? null : <SituacaoCadastro situacao={restaurante.situacao} />}
      <SituacaoAssinatura assinatura={restaurante.assinatura} />
      {aprovado ? (
        <AbrirLoja
          restaurante={restaurante}
          aoMudar={(r) => setEstado({ tipo: 'ok', restaurante: { ...restaurante, ...r } })}
        />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
        {ATALHOS.map((a) => (
          <Atalho key={a.titulo} {...a} />
        ))}
      </View>
    </Tela>
  );
}

const ATALHOS = [
  { icone: '🧾', titulo: 'Pedidos', dica: 'Delivery, retirada e mesa', rota: '/restaurante/pedidos' },
  { icone: '🍽️', titulo: 'Cardápio', dica: 'Produtos, fotos e preços', rota: '/restaurante/cardapio' },
  { icone: '👥', titulo: 'Profissionais', dica: 'Equipe, funções e comissão', rota: '/restaurante/funcionarios' },
  { icone: '🏪', titulo: 'Minha loja', dica: 'Dados, horários e link', rota: '/restaurante/loja' },
  { icone: '📊', titulo: 'Relatórios gerenciais', dica: 'Vendas, lucro e comissões', rota: '/restaurante/metricas' },
  { icone: '🪑', titulo: 'Mesas e QR Code', dica: 'Pedidos na mesa', rota: '/restaurante/mesas' },
  { icone: '🛵', titulo: 'Entregadores', dica: 'Quem leva os pedidos', rota: '/restaurante/entregadores' },
] as const;

function Atalho({ icone, titulo, dica, rota }: (typeof ATALHOS)[number]) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={titulo}
      onPress={() => router.push(rota)}
      style={({ pressed }) => ({
        width: '48%',
        flexGrow: 1,
        minHeight: 116,
        padding: Spacing.three,
        gap: Spacing.one,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: tema.border,
        backgroundColor: pressed ? tema.backgroundElement : tema.background,
      })}>
      <ThemedText style={{ fontSize: 30, lineHeight: 36 }}>{icone}</ThemedText>
      <ThemedText type="smallBold">{titulo}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {dica}
      </ThemedText>
    </Pressable>
  );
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
