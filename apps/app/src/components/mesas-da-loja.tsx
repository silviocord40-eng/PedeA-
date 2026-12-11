import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ErroApi, type Mesa } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

/**
 * Cadastro das mesas e o QR Code de cada uma, na tela Minha loja.
 * As contas abertas, o garçom e o fechamento da mesa ficam no ícone Mesas do painel.
 */
export function MesasDaLoja() {
  const { token } = useSessao();
  const [lista, setLista] = useState<Mesa[] | null>(null);
  const [numero, setNumero] = useState('');
  const [verQr, setVerQr] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setLista(await api<Mesa[]>('/restaurantes/meu/mesas', { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function acao(fn: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
      await carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Mesas e QR Code</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Cada mesa tem um QR Code. O cliente escaneia, vê o cardápio e pede sem baixar nada. As contas abertas ficam no
        ícone Mesas do painel.
      </ThemedText>
      <Campo rotulo="Nova mesa" placeholder="Ex.: 1, 2, Varanda 3" value={numero} onChangeText={setNumero} />
      <Botao
        titulo="Criar mesa"
        carregando={ocupado}
        desativado={!numero.trim()}
        onPress={() =>
          acao(async () => {
            const nova = await api<Mesa>('/restaurantes/meu/mesas', { metodo: 'POST', token, corpo: { numero } });
            setNumero('');
            setVerQr(nova.id);
          })
        }
      />
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nenhuma mesa cadastrada.
        </ThemedText>
      ) : null}
      {lista?.map((m) => (
        <View key={m.id} style={{ gap: Spacing.two, paddingTop: Spacing.two }}>
          <ThemedText type="smallBold">Mesa {m.numero}</ThemedText>
          {verQr === m.id ? (
            <View style={{ alignItems: 'center', gap: Spacing.two }}>
              <Image
                source={{ uri: m.qrCodePng }}
                style={{ width: 220, height: 220 }}
                accessibilityLabel={`QR Code da mesa ${m.numero}`}
              />
              <ThemedText type="small" selectable themeColor="textSecondary">
                {m.link}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Imprima ou salve a imagem e cole na mesa.
              </ThemedText>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Botao
                titulo={verQr === m.id ? 'Esconder QR Code' : 'Ver QR Code'}
                variante="secundario"
                onPress={() => setVerQr(verQr === m.id ? null : m.id)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Botao
                titulo="Remover mesa"
                variante="secundario"
                desativado={ocupado || !!m.conta}
                onPress={() =>
                  acao(() => api(`/restaurantes/meu/mesas/${m.id}`, { metodo: 'DELETE', token }))
                }
              />
            </View>
          </View>
          {m.conta ? (
            <ThemedText type="small" themeColor="textSecondary">
              A mesa tem conta aberta: feche a conta em Mesas antes de remover.
            </ThemedText>
          ) : null}
        </View>
      ))}
    </Cartao>
  );
}
