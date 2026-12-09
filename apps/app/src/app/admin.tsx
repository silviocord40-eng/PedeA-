import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi } from '@/lib/api';
import { formatarData, mascaraCelular, mascaraCnpj } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Situacao = 'pendente' | 'aprovado' | 'recusado';

interface RestauranteAdmin {
  id: string;
  nome: string;
  cnpj: string;
  telefone: string;
  enderecoTexto: string;
  situacao: Situacao;
  criadoEm: string;
}

const ABAS: { valor: Situacao; rotulo: string }[] = [
  { valor: 'pendente', rotulo: 'Aguardando' },
  { valor: 'aprovado', rotulo: 'Aprovados' },
  { valor: 'recusado', rotulo: 'Recusados' },
];

/** Administração do PedeAí: aprovar ou recusar o cadastro dos restaurantes. */
export default function AdminTela() {
  const { token, usuario } = useExigirLogin();
  const tema = useTheme();
  const [aba, setAba] = useState<Situacao>('pendente');
  const [lista, setLista] = useState<RestauranteAdmin[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    setErro(null);
    try {
      setLista(await api<RestauranteAdmin[]>(`/admin/restaurantes?situacao=${aba}`, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, aba]);

  useEffect(() => {
    setLista(null);
    carregar();
  }, [carregar]);

  async function decidir(id: string, acao: 'aprovar' | 'recusar') {
    setOcupado(id);
    setErro(null);
    try {
      await api(`/admin/restaurantes/${id}/${acao}`, { metodo: 'POST', token });
      await carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(null);
    }
  }

  if (usuario && usuario.papel !== 'admin') {
    return (
      <Tela>
        <Erro mensagem="Esta área é só para a equipe do PedeAí." />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Administração</ThemedText>
      <ThemedText themeColor="textSecondary">
        Confira os dados e aprove o restaurante. A aprovação começa os 30 dias de teste grátis.
      </ThemedText>
      <View accessibilityRole="radiogroup" style={estilos.chips}>
        {ABAS.map((a) => {
          const ativa = a.valor === aba;
          return (
            <Pressable
              key={a.valor}
              accessibilityRole="radio"
              accessibilityState={{ checked: ativa }}
              onPress={() => setAba(a.valor)}
              style={[
                estilos.chip,
                { borderColor: ativa ? tema.primary : tema.border, backgroundColor: ativa ? tema.primary : 'transparent' },
              ]}>
              <ThemedText type="small" style={{ color: ativa ? tema.onPrimary : tema.text }}>
                {a.rotulo}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? <ThemedText themeColor="textSecondary">Nenhum restaurante aqui.</ThemedText> : null}
      {lista?.map((r) => (
        <Cartao key={r.id}>
          <ThemedText type="smallBold">{r.nome}</ThemedText>
          <ThemedText type="small">CNPJ: {mascaraCnpj(r.cnpj)}</ThemedText>
          <ThemedText type="small">Celular: {mascaraCelular(r.telefone.replace('+55', ''))}</ThemedText>
          <ThemedText type="small">Endereço: {r.enderecoTexto}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Cadastrado em {formatarData(r.criadoEm)}
          </ThemedText>
          {r.situacao !== 'aprovado' ? (
            <Botao titulo="Aprovar" carregando={ocupado === r.id} onPress={() => decidir(r.id, 'aprovar')} />
          ) : null}
          {r.situacao !== 'recusado' ? (
            <Botao
              titulo={r.situacao === 'aprovado' ? 'Suspender' : 'Recusar'}
              variante="secundario"
              desativado={ocupado === r.id}
              onPress={() => decidir(r.id, 'recusar')}
            />
          ) : null}
        </Cartao>
      ))}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: Spacing.three, paddingVertical: Spacing.one },
});
