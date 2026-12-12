import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type CaixaTurno,
  ErroApi,
  FORMAS_CONFERIDAS,
  type FormaConferida,
  ROTULO_FORMA_RECEBIMENTO,
  type SituacaoCaixa,
} from '@/lib/api';
import { formatarPreco, lerPreco } from '@/lib/formatar';
import { imprimirFechamento } from '@/lib/imprimir-fechamento';
import { useSessao } from '@/lib/sessao';

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Abertura e fechamento do caixa (turno), com o histórico dos fechamentos. */
export function FechamentoCaixa({ token, atualizar }: { token: string | null | undefined; atualizar: number }) {
  const [situacao, setSituacao] = useState<SituacaoCaixa | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ultimo, setUltimo] = useState<CaixaTurno | null>(null);
  const { usuario } = useSessao();
  const imprimir = (c: CaixaTurno) => imprimirFechamento(c, situacao?.restauranteNome, usuario?.nome);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setSituacao(await api<SituacaoCaixa>('/restaurantes/meu/caixa', { token }));
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);
  useEffect(() => {
    carregar();
  }, [carregar, atualizar]);

  if (!situacao) return erro ? <Erro mensagem={erro} /> : <ActivityIndicator />;
  return (
    <>
      {ultimo ? <ResultadoFechamento caixa={ultimo} titulo="Caixa fechado" aoImprimir={imprimir} /> : null}
      {situacao.aberto ? (
        <CaixaAberto
          caixa={situacao.aberto}
          temComandasAbertas={situacao.temComandasAbertas}
          token={token}
          aoFechar={(c) => {
            setUltimo(c);
            carregar();
          }}
        />
      ) : (
        <AbrirCaixa
          token={token}
          aoAbrir={() => {
            setUltimo(null);
            carregar();
          }}
        />
      )}
      <Erro mensagem={erro} />
      <Historico fechamentos={situacao.fechamentos.filter((f) => f.id !== ultimo?.id)} aoImprimir={imprimir} />
    </>
  );
}

function AbrirCaixa({ token, aoAbrir }: { token: string | null | undefined; aoAbrir: () => void }) {
  const { usuario } = useSessao();
  const [fundo, setFundo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function abrir() {
    const valor = fundo.trim() ? lerPreco(fundo) : 0;
    if (valor === null) return setErro('Valor inválido. Ex.: 100,00');
    setErro(null);
    setOcupado(true);
    try {
      await api('/restaurantes/meu/caixa/abrir', { metodo: 'POST', token, corpo: { valorInicialCentavos: valor } });
      setFundo('');
      aoAbrir();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }
  return (
    <Cartao>
      <ThemedText type="smallBold">O caixa está fechado</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Abra o caixa no começo do turno com o dinheiro que fica na gaveta para troco. As comandas recebidas a partir de
        agora entram neste caixa.
      </ThemedText>
      {usuario ? (
        <ThemedText type="small">
          O caixa será aberto em nome de <ThemedText type="smallBold">{usuario.nome}</ThemedText>.
        </ThemedText>
      ) : null}
      <Campo
        rotulo="Fundo de troco"
        placeholder="Ex.: 100,00"
        keyboardType="decimal-pad"
        value={fundo}
        onChangeText={setFundo}
      />
      <Erro mensagem={erro} />
      <Botao titulo="Abrir caixa" carregando={ocupado} onPress={abrir} />
    </Cartao>
  );
}

function CaixaAberto({
  caixa,
  temComandasAbertas,
  token,
  aoFechar,
}: {
  caixa: CaixaTurno;
  temComandasAbertas: boolean;
  token: string | null | undefined;
  aoFechar: (c: CaixaTurno) => void;
}) {
  const tema = useTheme();
  const esperado = caixa.esperado!;
  const [fechando, setFechando] = useState(false);
  const [contado, setContado] = useState<Record<FormaConferida, string>>({ dinheiro: '', debito: '', credito: '', pix: '' });
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const valores = Object.fromEntries(
    FORMAS_CONFERIDAS.map((f) => [f, contado[f].trim() ? lerPreco(contado[f]) : null]),
  ) as Record<FormaConferida, number | null>;

  async function fechar() {
    if (valores.dinheiro === null) return setErro('Conte o dinheiro da gaveta (com o fundo de troco) e informe o valor.');
    const invalida = FORMAS_CONFERIDAS.find((f) => contado[f].trim() && valores[f] === null);
    if (invalida) return setErro(`Valor inválido em ${ROTULO_FORMA_RECEBIMENTO[invalida]}. Ex.: 150,00`);
    setErro(null);
    setOcupado(true);
    try {
      const fechado = await api<CaixaTurno>('/restaurantes/meu/caixa/fechar', {
        metodo: 'POST',
        token,
        corpo: { contado: valores, observacao: observacao.trim() || undefined },
      });
      aoFechar(fechado);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <View style={estilos.linha}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          Caixa aberto
        </ThemedText>
        <ThemedText type="small" style={{ color: tema.primary }}>
          desde {dataHora(caixa.abertoEm)}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {caixa.abertoPorNome ? `Aberto por ${caixa.abertoPorNome} · ` : ''}Fundo de troco{' '}
        {formatarPreco(caixa.valorInicialCentavos)} · {esperado.comandas}{' '}
        {esperado.comandas === 1 ? 'comanda recebida' : 'comandas recebidas'} ({formatarPreco(esperado.vendasCentavos)})
      </ThemedText>

      <View style={estilos.linha}>
        <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
          Esperado
        </ThemedText>
        {fechando ? (
          <>
            <ThemedText type="small" themeColor="textSecondary" style={estilos.coluna}>
              Contado
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={estilos.colunaDif}>
              Diferença
            </ThemedText>
          </>
        ) : null}
      </View>
      {FORMAS_CONFERIDAS.map((f) => {
        const dif = valores[f] === null ? null : valores[f]! - esperado[f];
        return (
          <View key={f} style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <ThemedText type="small">
                {ROTULO_FORMA_RECEBIMENTO[f]}
                {f === 'dinheiro' ? ' (com o fundo, obrigatório)' : ''}
              </ThemedText>
              <ThemedText type="smallBold">{formatarPreco(esperado[f])}</ThemedText>
            </View>
            {fechando ? (
              <>
                <View style={estilos.coluna}>
                  <Campo
                    rotulo=""
                    accessibilityLabel={`Contado em ${ROTULO_FORMA_RECEBIMENTO[f]}`}
                    placeholder="0,00"
                    keyboardType="decimal-pad"
                    value={contado[f]}
                    onChangeText={(v) => setContado({ ...contado, [f]: v })}
                  />
                </View>
                <ThemedText type="smallBold" style={[estilos.colunaDif, { color: corDiferenca(dif, tema) }]}>
                  {dif === null ? '—' : textoDiferenca(dif)}
                </ThemedText>
              </>
            ) : null}
          </View>
        );
      })}
      {esperado.app > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Pago pelo app (não passa pelo caixa): {formatarPreco(esperado.app)}
        </ThemedText>
      ) : null}
      {esperado.naoInformada > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Recebido sem forma informada: {formatarPreco(esperado.naoInformada)}
        </ThemedText>
      ) : null}
      {esperado.trocoCentavos > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Troco dado no turno: {formatarPreco(esperado.trocoCentavos)}
        </ThemedText>
      ) : null}

      {fechando ? (
        <>
          {temComandasAbertas ? (
            <ThemedText type="small" style={{ color: tema.danger }}>
              Ainda há comandas abertas. Elas não entram neste fechamento: ficam para o próximo caixa.
            </ThemedText>
          ) : null}
          <Campo
            rotulo="Observação (opcional)"
            placeholder="Ex.: sangria de R$ 200,00 para o cofre"
            value={observacao}
            onChangeText={setObservacao}
          />
          <Erro mensagem={erro} />
          <Botao titulo="Confirmar fechamento" carregando={ocupado} onPress={fechar} />
          <Botao titulo="Voltar" variante="secundario" desativado={ocupado} onPress={() => setFechando(false)} />
        </>
      ) : (
        <Botao titulo="Fechar caixa" onPress={() => setFechando(true)} />
      )}
    </Cartao>
  );
}

function ResultadoFechamento({
  caixa,
  titulo,
  aoImprimir,
}: {
  caixa: CaixaTurno;
  titulo?: string;
  aoImprimir: (c: CaixaTurno) => string | null;
}) {
  const tema = useTheme();
  const [erro, setErro] = useState<string | null>(null);
  const total = caixa.diferenca?.totalCentavos ?? 0;
  return (
    <Cartao>
      <View style={estilos.linha}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          {titulo ?? `Caixa de ${dataHora(caixa.abertoEm)}`}
        </ThemedText>
        <ThemedText type="smallBold" style={{ color: corDiferenca(total, tema) }}>
          {total === 0 ? 'Bateu' : total > 0 ? `Sobrou ${formatarPreco(total)}` : `Faltou ${formatarPreco(-total)}`}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {dataHora(caixa.abertoEm)} até {caixa.fechadoEm ? dataHora(caixa.fechadoEm) : '...'}
        {caixa.fechadoPorNome ? ` · fechado por ${caixa.fechadoPorNome}` : ''}
      </ThemedText>
      {FORMAS_CONFERIDAS.map((f) => {
        const dif = caixa.diferenca?.porForma[f] ?? null;
        return (
          <View key={f} style={estilos.linha}>
            <ThemedText type="small" style={{ flex: 1 }}>
              {ROTULO_FORMA_RECEBIMENTO[f]}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={estilos.coluna}>
              {formatarPreco(caixa.esperado?.[f] ?? 0)}
            </ThemedText>
            <ThemedText type="small" style={estilos.coluna}>
              {caixa.contado?.[f] == null ? 'não contado' : formatarPreco(caixa.contado[f]!)}
            </ThemedText>
            <ThemedText type="smallBold" style={[estilos.colunaDif, { color: corDiferenca(dif, tema) }]}>
              {dif === null ? '—' : textoDiferenca(dif)}
            </ThemedText>
          </View>
        );
      })}
      <ThemedText type="small" themeColor="textSecondary">
        Fundo de troco {formatarPreco(caixa.valorInicialCentavos)} · vendas {formatarPreco(caixa.esperado?.vendasCentavos ?? 0)}{' '}
        em {caixa.esperado?.comandas ?? 0} {caixa.esperado?.comandas === 1 ? 'comanda' : 'comandas'}
        {caixa.esperado?.app ? ` (${formatarPreco(caixa.esperado.app)} pelo app)` : ''}
      </ThemedText>
      {caixa.observacao ? <ThemedText type="small">Obs.: {caixa.observacao}</ThemedText> : null}
      <Botao
        titulo="Imprimir para assinar"
        variante="secundario"
        onPress={() => setErro(aoImprimir(caixa))}
      />
      <ThemedText type="small" themeColor="textSecondary">
        Sai com as linhas de assinatura do operador de caixa e do dono ou gerente.
      </ThemedText>
      <Erro mensagem={erro} />
    </Cartao>
  );
}

function Historico({
  fechamentos,
  aoImprimir,
}: {
  fechamentos: CaixaTurno[];
  aoImprimir: (c: CaixaTurno) => string | null;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const tema = useTheme();
  if (fechamentos.length === 0) return null;
  return (
    <>
      <ThemedText type="smallBold">Fechamentos anteriores</ThemedText>
      {fechamentos.map((c) =>
        aberto === c.id ? (
          <Pressable key={c.id} onPress={() => setAberto(null)} accessibilityRole="button">
            <ResultadoFechamento caixa={c} aoImprimir={aoImprimir} />
          </Pressable>
        ) : (
          <Pressable key={c.id} onPress={() => setAberto(c.id)} accessibilityRole="button">
            <Cartao>
              <View style={estilos.linha}>
                <ThemedText type="small" style={{ flex: 1 }}>
                  {dataHora(c.abertoEm)} até {c.fechadoEm ? dataHora(c.fechadoEm) : '...'}
                </ThemedText>
                <ThemedText type="smallBold" style={{ color: corDiferenca(c.diferenca?.totalCentavos ?? 0, tema) }}>
                  {textoDiferenca(c.diferenca?.totalCentavos ?? 0, true)}
                </ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                Vendas {formatarPreco(c.esperado?.vendasCentavos ?? 0)}
                {c.fechadoPorNome ? ` · ${c.fechadoPorNome}` : ''} · toque para ver
              </ThemedText>
            </Cartao>
          </Pressable>
        ),
      )}
    </>
  );
}

function textoDiferenca(dif: number, curto = false) {
  if (dif === 0) return curto ? 'Bateu' : 'ok';
  return dif > 0 ? `+${formatarPreco(dif)}` : `−${formatarPreco(-dif)}`;
}

function corDiferenca(dif: number | null, tema: ReturnType<typeof useTheme>) {
  if (dif === null) return tema.textSecondary;
  if (dif === 0) return '#2F9E44';
  return tema.danger;
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  coluna: { width: 96 },
  colunaDif: { width: 84, textAlign: 'right' },
});
