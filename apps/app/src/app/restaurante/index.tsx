import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { formatarData, mascaraCelular, mascaraCnpj } from '@/lib/formatar';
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
          else setEstado({ tipo: 'erro', mensagem: e instanceof ErroApi ? e.message : 'Algo deu errado.' });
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
      <Botao titulo="Montar cardápio" onPress={() => router.push('/restaurante/cardapio')} />
      <Cartao>
        <ThemedText type="smallBold">Dados do cadastro</ThemedText>
        <ThemedText type="small">CNPJ: {mascaraCnpj(restaurante.cnpj)}</ThemedText>
        <ThemedText type="small">Celular: {mascaraCelular(restaurante.telefone.replace('+55', ''))}</ThemedText>
        <ThemedText type="small">Endereço: {restaurante.enderecoTexto}</ThemedText>
      </Cartao>
    </Tela>
  );
}

function SituacaoCadastro({ situacao }: { situacao: MeuRestaurante['situacao'] }) {
  const tema = useTheme();
  const textos = {
    pendente: { titulo: 'Cadastro em análise', texto: 'Nossa equipe está conferindo seus dados.', cor: tema.textSecondary },
    aprovado: { titulo: 'Cadastro aprovado', texto: 'Sua loja está liberada no PedeAí.', cor: tema.success },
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
    ativa: { titulo: 'Assinatura ativa', texto: `Plano de ${precoMensal} por mês.`, cor: tema.success },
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
