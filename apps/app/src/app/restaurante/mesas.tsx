import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  ErroApi,
  type FormaRecebimento,
  type Funcionario,
  type Mesa,
  type MeuRestaurante,
  ROTULO_FORMA_RECEBIMENTO,
  ROTULO_STATUS,
  type StatusPedido,
} from '@/lib/api';
import { formatarPreco, mascaraCpf } from '@/lib/formatar';
import { imprimirComandaDaMesa } from '@/lib/imprimir-comanda';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';
import { usePedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

/**
 * Ícone Mesas do painel: contas abertas, garçom e fechamento. O cadastro das mesas e o QR Code ficam em Minha loja.
 * Atualiza na hora quando sai pedido numa mesa. O garçom vê as mesas dele primeiro, e a notificação de pedido
 * novo abre a tela com a mesa em destaque.
 */
export default function MesasTela() {
  const tema = useTheme();
  const { token } = useExigirLogin();
  const { usuario } = useSessao();
  /** Nome da loja, no topo da comanda impressa. */
  const [loja, setLoja] = useState<string | null>(null);
  const { mesa: mesaAvisada } = useLocalSearchParams<{ mesa?: string }>();
  /** Cadastro de quem está logado na equipe (null para o dono), para achar as mesas dele. */
  const [eu, setEu] = useState<string | null>(null);
  /** A loja distribui as mesas entre os garçons (escolha do dono em Minha loja). */
  const [distribuir, setDistribuir] = useState(false);
  const [lista, setLista] = useState<Mesa[] | null>(null);
  const [garcons, setGarcons] = useState<Funcionario[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** Como cada mesa pagou, para registrar nas comandas ao fechar a conta. */
  const [formas, setFormas] = useState<Record<string, FormaRecebimento>>({});
  /** Loja que emite nota: CPF que a mesa pediu na nota (opcional). */
  const [emiteNota, setEmiteNota] = useState(false);
  const [cpfs, setCpfs] = useState<Record<string, string>>({});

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
      api<MeuRestaurante>('/restaurantes/meu', { token })
        // Sem mesas distribuídas, nenhuma mesa é "minha": todos os garçons atendem todas.
        .then((r) => {
          setLoja(r.nome);
          setEmiteNota(r.emiteNota);
          setDistribuir(r.distribuirMesas);
          setEu(r.distribuirMesas ? r.acesso.funcionarioId : null);
        })
        .catch(() => {});
    if (token)
      api<Funcionario[]>('/restaurantes/meu/funcionarios', { token })
        .then((equipe) => setGarcons(equipe.filter((f) => f.cargo === 'garcom' && f.habilitado !== false)))
        .catch(() => {});
  }, [carregar, token]);
  // Pedido novo numa mesa aparece na hora; a cada tanto recarrega também, caso a conexão ao vivo caia.
  const aoVivo = usePedidosAoVivo(token, carregar);
  useIntervalo(carregar, aoVivo ? 60000 : 15000);

  /** As mesas do garçom logado vêm primeiro; a ordem do resto não muda. */
  const ordenadas = useMemo(
    () => (lista && eu ? [...lista].sort((a, b) => Number(b.garcomId === eu) - Number(a.garcomId === eu)) : lista),
    [lista, eu],
  );
  const temMinhas = !!eu && !!lista?.some((m) => m.garcomId === eu);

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
        As contas abertas de cada mesa. A conta é paga no caixa ou na maquininha. Para criar mesas e ver o QR Code, vá
        em Minha loja.
      </ThemedText>
      <Erro mensagem={erro} />
      {!lista ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? (
        <ThemedText themeColor="textSecondary">Nenhuma mesa cadastrada. Crie as mesas em Minha loja.</ThemedText>
      ) : null}
      {temMinhas ? (
        <ThemedText type="small" themeColor="textSecondary">
          Suas mesas aparecem primeiro. Quando sair pedido nelas, você recebe a notificação.
        </ThemedText>
      ) : null}
      {ordenadas?.map((m) => {
        const minha = !!eu && m.garcomId === eu;
        const novos = m.conta?.pedidos.filter((p) => NOVO.includes(p.status)).length ?? 0;
        return (
          <Cartao key={m.id} destaque={m.id === mesaAvisada || (minha && novos > 0)}>
            <ThemedText type="smallBold">
              Mesa {m.numero}
              {minha ? ' · Sua mesa' : ''}
            </ThemedText>
            {novos > 0 ? (
              <ThemedText type="smallBold" style={{ color: tema.primary }}>
                {novos === 1 ? 'Pedido novo nesta mesa' : `${novos} pedidos novos nesta mesa`}
              </ThemedText>
            ) : null}
            {/* Quem é o garçom da mesa: o dono escolhe em Minha loja, quando distribui as mesas. */}
            {distribuir && !minha && m.garcomId && garcons.some((g) => g.id === m.garcomId) ? (
              <ThemedText type="small" themeColor="textSecondary">
                Garçom: {garcons.find((g) => g.id === m.garcomId)!.nome}
              </ThemedText>
            ) : null}
            {m.conta ? (
              <>
                <ThemedText type="small">
                  Conta aberta: {formatarPreco(m.conta.totalCentavos)} em {m.conta.pedidos.length}{' '}
                  {m.conta.pedidos.length === 1 ? 'pedido' : 'pedidos'}
                </ThemedText>
                {m.conta.pedidos.map((p) => {
                  const cancelado = p.status === 'cancelado' || p.status === 'recusado';
                  return (
                    <View key={p.id} style={{ gap: 2, paddingTop: Spacing.one }}>
                      <ThemedText
                        type="smallBold"
                        style={NOVO.includes(p.status) ? { color: tema.primary } : undefined}>
                        {NOVO.includes(p.status) ? 'Novo · ' : ''}#{p.numero}{' '}
                        {p.nomeCliente ? `(${p.nomeCliente}) ` : ''}· {ROTULO_STATUS[p.status]} ·{' '}
                        {formatarPreco(p.totalCentavos)}
                      </ThemedText>
                      {/* Os itens de cada pedido (também os feitos pelo QR Code), para o garçom saber o que levar. */}
                      {p.itens.map((i, n) => (
                        <View key={n} style={{ paddingLeft: Spacing.two }}>
                          <ThemedText
                            type="small"
                            themeColor={cancelado ? 'textSecondary' : undefined}
                            style={cancelado ? { textDecorationLine: 'line-through' } : undefined}>
                            {i.quantidade}× {i.nome}
                            {i.brinde ? ' (brinde)' : ''}
                          </ThemedText>
                          {i.adicionais ? (
                            <ThemedText type="small" themeColor="textSecondary">
                              + {i.adicionais}
                            </ThemedText>
                          ) : null}
                          {i.observacao ? (
                            <ThemedText type="small" themeColor="textSecondary">
                              Obs.: {i.observacao}
                            </ThemedText>
                          ) : null}
                        </View>
                      ))}
                      {p.observacao ? (
                        <ThemedText type="small" themeColor="textSecondary" style={{ paddingLeft: Spacing.two }}>
                          Obs. do pedido: {p.observacao}
                        </ThemedText>
                      ) : null}
                      {p.status === 'pronto' ? (
                        <Botao
                          titulo="Entreguei na mesa"
                          desativado={ocupado}
                          onPress={() =>
                            acao(() =>
                              api(`/restaurantes/meu/pedidos/${p.id}/status`, {
                                metodo: 'POST',
                                token,
                                corpo: { status: 'servido' },
                              }),
                            )
                          }
                        />
                      ) : null}
                    </View>
                  );
                })}
                {m.conta.fechamentoPedidoEm ? (
                  <ThemedText type="smallBold" style={{ color: tema.danger }}>
                    O cliente pediu para fechar a comanda
                    {m.conta.formaPreferida
                      ? ` (vai pagar com ${ROTULO_FORMA_RECEBIMENTO[m.conta.formaPreferida]})`
                      : ''}
                    .
                  </ThemedText>
                ) : null}
                <Botao
                  titulo="Imprimir comanda"
                  variante="secundario"
                  onPress={() =>
                    setErro(
                      imprimirComandaDaMesa(
                        m,
                        loja,
                        usuario?.nome,
                        garcons.find((g) => g.id === m.garcomId)?.nome,
                      ),
                    )
                  }
                />
                <ThemedText type="small" themeColor="textSecondary">
                  Como a mesa pagou?
                </ThemedText>
                <Pilulas
                  opcoes={FORMAS_MESA}
                  valor={formas[m.id] ?? m.conta.formaPreferida ?? null}
                  desativado={ocupado}
                  aoEscolher={(f) => setFormas({ ...formas, [m.id]: f })}
                />
                {emiteNota ? (
                  <Campo
                    rotulo="CPF na nota (opcional)"
                    placeholder="000.000.000-00"
                    keyboardType="number-pad"
                    value={cpfs[m.id] ?? ''}
                    onChangeText={(v) => setCpfs({ ...cpfs, [m.id]: mascaraCpf(v) })}
                  />
                ) : null}
                <Botao
                  titulo="Conta paga, fechar mesa"
                  desativado={ocupado || !(formas[m.id] ?? m.conta.formaPreferida)}
                  onPress={() =>
                    acao(async () => {
                      await api(`/restaurantes/meu/mesas/${m.id}/fechar-conta`, {
                        metodo: 'POST',
                        token,
                        corpo: {
                          forma: formas[m.id] ?? m.conta?.formaPreferida,
                          ...(cpfs[m.id] ? { cpf: cpfs[m.id] } : {}),
                        },
                      });
                      // O CPF é só desta conta: os próximos clientes da mesa começam sem ele.
                      setCpfs(({ [m.id]: _usado, ...resto }) => resto);
                    })
                  }
                />
              </>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                Sem conta aberta.
              </ThemedText>
            )}
          </Cartao>
        );
      })}
    </Tela>
  );
}

/** Pedido novo na mesa: chegou e está na fila da cozinha, ainda sem começar o preparo. */
const NOVO: StatusPedido[] = ['recebido', 'aceito'];

const FORMAS_MESA = (['dinheiro', 'debito', 'credito', 'pix'] as const).map((f) => ({
  valor: f as FormaRecebimento,
  rotulo: ROTULO_FORMA_RECEBIMENTO[f],
}));
