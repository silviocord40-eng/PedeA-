import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { CampoFoto } from '@/components/campo-foto';
import { LinkDePedidos } from '@/components/link-pedidos';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { formatarData, lerPreco, mascaraCelular, mascaraCnpj, precoParaCampo } from '@/lib/formatar';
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
  return (
    <Tela>
      <ThemedText type="subtitle">{restaurante.nome}</ThemedText>
      <SituacaoCadastro situacao={restaurante.situacao} />
      <SituacaoAssinatura assinatura={restaurante.assinatura} />
      <LinkDePedidos token={token} aprovado={restaurante.situacao === 'aprovado'} />
      {restaurante.situacao === 'aprovado' ? (
        <AjustesLoja
          restaurante={restaurante}
          aoMudar={(r) => setEstado({ tipo: 'ok', restaurante: { ...restaurante, ...r } })}
        />
      ) : null}
      <Botao titulo="Pedidos" onPress={() => router.push('/restaurante/pedidos')} />
      <Botao
        titulo="Métricas e faturamento"
        variante="secundario"
        onPress={() => router.push('/restaurante/metricas')}
      />
      <Botao titulo="Montar cardápio" variante="secundario" onPress={() => router.push('/restaurante/cardapio')} />
      <Botao titulo="Mesas e QR Codes" variante="secundario" onPress={() => router.push('/restaurante/mesas')} />
      <Botao titulo="Funcionários" variante="secundario" onPress={() => router.push('/restaurante/funcionarios')} />
      <Botao titulo="Entregadores" variante="secundario" onPress={() => router.push('/restaurante/entregadores')} />
      <Cartao>
        <ThemedText type="smallBold">Dados do cadastro</ThemedText>
        <ThemedText type="small">CNPJ: {mascaraCnpj(restaurante.cnpj)}</ThemedText>
        <ThemedText type="small">Celular: {mascaraCelular(restaurante.telefone.replace('+55', ''))}</ThemedText>
        <ThemedText type="small">Endereço: {restaurante.enderecoTexto}</ThemedText>
      </Cartao>
      <FotosLoja
        restaurante={restaurante}
        aoMudar={(r) => setEstado({ tipo: 'ok', restaurante: { ...restaurante, ...r } })}
      />
    </Tela>
  );
}

function AjustesLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const tema = useTheme();
  const [taxa, setTaxa] = useState(precoParaCampo(restaurante.taxaEntregaCentavos));
  const [tempos, setTempos] = useState({
    entregaMin: String(restaurante.tempoEntregaMin),
    entregaMax: String(restaurante.tempoEntregaMax),
    retiradaMin: String(restaurante.tempoRetiradaMin),
    retiradaMax: String(restaurante.tempoRetiradaMax),
  });
  const mudarTempo = (campo: keyof typeof tempos, valor: string) =>
    setTempos((t) => ({ ...t, [campo]: valor.replace(/\D/g, '').slice(0, 3) }));
  const temposMudaram =
    Number(tempos.entregaMin) !== restaurante.tempoEntregaMin ||
    Number(tempos.entregaMax) !== restaurante.tempoEntregaMax ||
    Number(tempos.retiradaMin) !== restaurante.tempoRetiradaMin ||
    Number(tempos.retiradaMax) !== restaurante.tempoRetiradaMax;
  const temposValidos =
    Object.values(tempos).every((v) => Number(v) >= 1 && Number(v) <= 240) &&
    Number(tempos.entregaMin) <= Number(tempos.entregaMax) &&
    Number(tempos.retiradaMin) <= Number(tempos.retiradaMax);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function salvar(dados: Record<string, unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      aoMudar(
        await api<MeuRestaurante>('/restaurantes/meu', {
          metodo: 'PATCH',
          token,
          corpo: dados,
        }),
      );
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  const taxaCentavos = lerPreco(taxa);
  return (
    <Cartao>
      <ThemedText
        type="smallBold"
        style={{
          color: restaurante.aberto ? tema.success : tema.textSecondary,
        }}>
        {restaurante.aberto ? 'Loja aberta, recebendo pedidos' : 'Loja fechada'}
      </ThemedText>
      <Botao
        titulo={restaurante.aberto ? 'Fechar a loja' : 'Abrir a loja'}
        variante={restaurante.aberto ? 'secundario' : 'primario'}
        carregando={ocupado}
        onPress={() => salvar({ aberto: !restaurante.aberto })}
      />
      <Botao
        titulo={restaurante.aceitaDelivery ? 'Parar de fazer entregas' : 'Voltar a fazer entregas'}
        variante="secundario"
        desativado={ocupado}
        onPress={() => salvar({ aceitaDelivery: !restaurante.aceitaDelivery })}
      />
      <Botao
        titulo={restaurante.aceitaRetirada ? 'Parar a retirada na loja' : 'Aceitar retirada na loja'}
        variante="secundario"
        desativado={ocupado}
        onPress={() => salvar({ aceitaRetirada: !restaurante.aceitaRetirada })}
      />
      <ThemedText type="smallBold">Tempo que o cliente vê (minutos)</ThemedText>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Entrega: de"
            keyboardType="number-pad"
            value={tempos.entregaMin}
            onChangeText={(v) => mudarTempo('entregaMin', v)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="até"
            keyboardType="number-pad"
            value={tempos.entregaMax}
            onChangeText={(v) => mudarTempo('entregaMax', v)}
          />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Retirada: de"
            keyboardType="number-pad"
            value={tempos.retiradaMin}
            onChangeText={(v) => mudarTempo('retiradaMin', v)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="até"
            keyboardType="number-pad"
            value={tempos.retiradaMax}
            onChangeText={(v) => mudarTempo('retiradaMax', v)}
          />
        </View>
      </View>
      {temposMudaram ? (
        <Botao
          titulo="Salvar tempos"
          desativado={ocupado || !temposValidos}
          onPress={() =>
            salvar({
              tempoEntregaMin: Number(tempos.entregaMin),
              tempoEntregaMax: Number(tempos.entregaMax),
              tempoRetiradaMin: Number(tempos.retiradaMin),
              tempoRetiradaMax: Number(tempos.retiradaMax),
            })
          }
        />
      ) : null}
      <Campo
        rotulo="Taxa de entrega (R$)"
        keyboardType="decimal-pad"
        placeholder="0,00"
        value={taxa}
        onChangeText={setTaxa}
      />
      {taxaCentavos !== null && taxaCentavos !== restaurante.taxaEntregaCentavos ? (
        <Botao
          titulo="Salvar taxa de entrega"
          desativado={ocupado}
          onPress={() => salvar({ taxaEntregaCentavos: taxaCentavos })}
        />
      ) : null}
      <Erro mensagem={erro} />
    </Cartao>
  );
}

/** Logomarca e foto do restaurante: salvam assim que a foto termina de enviar. */
function FotosLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(dados: { logoUrl?: string | null; fotoUrl?: string | null }) {
    setErro(null);
    try {
      const r = await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo: dados });
      aoMudar({ logoUrl: r.logoUrl, fotoUrl: r.fotoUrl });
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  return (
    <Cartao>
      <CampoFoto rotulo="Logomarca" valor={restaurante.logoUrl} aoMudar={(logoUrl) => salvar({ logoUrl })} />
      <CampoFoto
        rotulo="Foto do restaurante"
        valor={restaurante.fotoUrl}
        aoMudar={(fotoUrl) => salvar({ fotoUrl })}
        formato="largo"
        dica="Aparece no topo do seu cardápio."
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
