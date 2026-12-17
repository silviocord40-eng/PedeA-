import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Marcadores, Pilulas } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ErroApi, type Funcionario, type Mesa, type MeuRestaurante } from '@/lib/api';
import { useSessao } from '@/lib/sessao';

/**
 * Cadastro das mesas e o QR Code de cada uma, na tela Minha loja. O dono também escolhe se distribui as mesas
 * entre os garçons e, se sim, quais mesas são de cada garçom.
 * As contas abertas e o fechamento da mesa ficam no ícone Mesas do painel.
 */
export function MesasDaLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const dono = restaurante.acesso.dono;
  const [garcons, setGarcons] = useState<Funcionario[]>([]);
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
    if (token && dono)
      api<Funcionario[]>('/restaurantes/meu/funcionarios', { token })
        .then((equipe) => setGarcons(equipe.filter((f) => f.cargo === 'garcom' && f.habilitado !== false)))
        .catch(() => {});
  }, [carregar, token, dono]);

  function distribuir(ligar: boolean) {
    if (ligar === restaurante.distribuirMesas) return;
    acao(async () => {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { distribuirMesas: ligar } });
      aoMudar({ distribuirMesas: ligar });
    });
  }

  /** Toca na mesa do garçom: se já é dele, fica sem garçom; senão, passa a ser dele (sai de quem tinha). */
  function tocarMesa(garcomId: string, mesa: Mesa) {
    acao(() =>
      api(`/restaurantes/meu/mesas/${mesa.id}`, {
        metodo: 'PATCH',
        token,
        corpo: { garcomId: mesa.garcomId === garcomId ? null : garcomId },
      }),
    );
  }

  const semGarcom = (lista ?? []).filter((m) => !garcons.some((g) => g.id === m.garcomId));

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
      {dono ? (
        <View style={{ gap: Spacing.two, paddingTop: Spacing.two }}>
          <ThemedText type="smallBold">Garçons nas mesas</ThemedText>
          <Pilulas
            opcoes={[
              { valor: 'nao', rotulo: 'Não distribuir' },
              { valor: 'sim', rotulo: 'Distribuir mesas por garçom' },
            ]}
            valor={restaurante.distribuirMesas ? 'sim' : 'nao'}
            desativado={ocupado}
            aoEscolher={(v) => distribuir(v === 'sim')}
          />
          <ThemedText type="small" themeColor="textSecondary">
            {restaurante.distribuirMesas
              ? 'Cada garçom cuida das mesas marcadas para ele e só ele é avisado dos pedidos delas. Toque nas mesas para marcar ou desmarcar.'
              : 'Todos os garçons atendem todas as mesas e são avisados de todos os pedidos.'}
          </ThemedText>
          {restaurante.distribuirMesas && lista?.length && garcons.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Cadastre os garçons em Profissionais para distribuir as mesas.
            </ThemedText>
          ) : null}
          {restaurante.distribuirMesas && lista?.length
            ? garcons.map((g) => (
                <View key={g.id} style={{ gap: Spacing.one }}>
                  <ThemedText type="small">{g.nome}</ThemedText>
                  <Marcadores
                    opcoes={lista.map((m) => ({ valor: m.id, rotulo: `Mesa ${m.numero}` }))}
                    marcados={lista.filter((m) => m.garcomId === g.id).map((m) => m.id)}
                    desativado={ocupado}
                    aoTocar={(id) =>
                      tocarMesa(
                        g.id,
                        lista.find((m) => m.id === id)!,
                      )
                    }
                  />
                </View>
              ))
            : null}
          {restaurante.distribuirMesas && garcons.length > 0 && semGarcom.length > 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Sem garçom: {semGarcom.map((m) => `mesa ${m.numero}`).join(', ')}. Os pedidos delas avisam toda a equipe.
            </ThemedText>
          ) : null}
        </View>
      ) : null}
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
                onPress={() => acao(() => api(`/restaurantes/meu/mesas/${m.id}`, { metodo: 'DELETE', token }))}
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
