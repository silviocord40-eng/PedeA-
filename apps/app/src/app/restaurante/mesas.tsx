import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type FormaRecebimento, type Funcionario, type Mesa, ROTULO_FORMA_RECEBIMENTO, ROTULO_STATUS } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';

export default function MesasTela() {
  const tema = useTheme();
  const { token } = useExigirLogin();
  const [lista, setLista] = useState<Mesa[] | null>(null);
  const [garcons, setGarcons] = useState<Funcionario[]>([]);
  const [numero, setNumero] = useState('');
  const [verQr, setVerQr] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** Como cada mesa pagou, para registrar nas comandas ao fechar a conta. */
  const [formas, setFormas] = useState<Record<string, FormaRecebimento>>({});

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
    if (token)
      api<Funcionario[]>('/restaurantes/meu/funcionarios', { token })
        .then((equipe) => setGarcons(equipe.filter((f) => f.cargo === 'garcom' && f.habilitado !== false)))
        .catch(() => {});
  }, [carregar, token]);
  useIntervalo(carregar, 15000);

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
    <Tela>
      <ThemedText type="subtitle">Mesas</ThemedText>
      <ThemedText themeColor="textSecondary">
        Cada mesa tem um QR Code. O cliente escaneia, vê o cardápio e pede sem baixar nada. A conta é paga no caixa ou
        na maquininha.
      </ThemedText>
      <Cartao>
        <Campo rotulo="Nova mesa" placeholder="Ex.: 1, 2, Varanda 3" value={numero} onChangeText={setNumero} />
        <Botao
          titulo="Criar mesa"
          carregando={ocupado}
          desativado={!numero.trim()}
          onPress={() =>
            acao(async () => {
              await api('/restaurantes/meu/mesas', {
                metodo: 'POST',
                token,
                corpo: { numero },
              });
              setNumero('');
            })
          }
        />
      </Cartao>
      <Erro mensagem={erro} />
      {!lista ? <ActivityIndicator /> : null}
      {lista?.map((m) => (
        <Cartao key={m.id}>
          <ThemedText type="smallBold">Mesa {m.numero}</ThemedText>
          {garcons.length > 0 ? (
            <View style={{ gap: Spacing.one }}>
              <ThemedText type="small" themeColor="textSecondary">
                Garçom da mesa
              </ThemedText>
              <Pilulas
                opcoes={[{ valor: '', rotulo: 'Nenhum' }, ...garcons.map((g) => ({ valor: g.id, rotulo: g.nome }))]}
                valor={m.garcomId ?? ''}
                desativado={ocupado}
                aoEscolher={(garcomId) =>
                  acao(() =>
                    api(`/restaurantes/meu/mesas/${m.id}`, {
                      metodo: 'PATCH',
                      token,
                      corpo: { garcomId: garcomId || null },
                    }),
                  )
                }
              />
            </View>
          ) : null}
          {m.conta ? (
            <>
              <ThemedText type="small">
                Conta aberta: {formatarPreco(m.conta.totalCentavos)} em {m.conta.pedidos.length}{' '}
                {m.conta.pedidos.length === 1 ? 'pedido' : 'pedidos'}
              </ThemedText>
              {m.conta.pedidos.map((p) => (
                <ThemedText key={p.id} type="small" themeColor="textSecondary">
                  #{p.numero} {p.nomeCliente ? `(${p.nomeCliente}) ` : ''}· {ROTULO_STATUS[p.status]} ·{' '}
                  {formatarPreco(p.totalCentavos)}
                </ThemedText>
              ))}
              {m.conta.fechamentoPedidoEm ? (
                <ThemedText type="smallBold" style={{ color: tema.danger }}>
                  O cliente pediu para fechar a comanda
                  {m.conta.formaPreferida ? ` (vai pagar com ${ROTULO_FORMA_RECEBIMENTO[m.conta.formaPreferida]})` : ''}.
                </ThemedText>
              ) : null}
              <ThemedText type="small" themeColor="textSecondary">
                Como a mesa pagou?
              </ThemedText>
              <Pilulas
                opcoes={FORMAS_MESA}
                valor={formas[m.id] ?? m.conta.formaPreferida ?? null}
                desativado={ocupado}
                aoEscolher={(f) => setFormas({ ...formas, [m.id]: f })}
              />
              <Botao
                titulo="Conta paga, fechar mesa"
                desativado={ocupado || !(formas[m.id] ?? m.conta.formaPreferida)}
                onPress={() =>
                  acao(() =>
                    api(`/restaurantes/meu/mesas/${m.id}/fechar-conta`, {
                      metodo: 'POST',
                      token,
                      corpo: { forma: formas[m.id] ?? m.conta?.formaPreferida },
                    }),
                  )
                }
              />
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              Sem conta aberta.
            </ThemedText>
          )}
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
                desativado={ocupado}
                onPress={() =>
                  acao(() =>
                    api(`/restaurantes/meu/mesas/${m.id}`, {
                      metodo: 'DELETE',
                      token,
                    }),
                  )
                }
              />
            </View>
          </View>
        </Cartao>
      ))}
    </Tela>
  );
}

const FORMAS_MESA = (['dinheiro', 'debito', 'credito', 'pix'] as const).map((f) => ({
  valor: f as FormaRecebimento,
  rotulo: ROTULO_FORMA_RECEBIMENTO[f],
}));
