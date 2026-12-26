import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { FechamentoCaixa } from '@/components/fechamento-caixa';
import { NotaDaComanda } from '@/components/nota-da-comanda';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Caixa,
  type Comanda,
  ErroApi,
  type FormaRecebimento,
  NOME_FORMA_PAGAMENTO,
  ROTULO_FORMA_RECEBIMENTO,
  ROTULO_STATUS,
  type SituacaoComanda,
} from '@/lib/api';
import { formatarPreco, lerPreco, mascaraCpf } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';
import { usePedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

type Filtro = SituacaoComanda | 'todas';
const FILTROS: { valor: Filtro; rotulo: string }[] = [
  { valor: 'aberta', rotulo: 'Abertas' },
  { valor: 'fechada', rotulo: 'Fechadas' },
  { valor: 'cancelada', rotulo: 'Canceladas' },
  { valor: 'todas', rotulo: 'Todas' },
];
/** Formas que o caixa escolhe; "Pago pelo app" vem sozinho nos pedidos pagos online. */
const FORMAS: { valor: FormaRecebimento; rotulo: string }[] = (['dinheiro', 'debito', 'credito', 'pix'] as const).map(
  (f) => ({ valor: f, rotulo: ROTULO_FORMA_RECEBIMENTO[f] }),
);

const DIA_MS = 24 * 60 * 60 * 1000;
/** Hoje em Vila Velha (UTC−3), AAAA-MM-DD. */
const hoje = () => new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
const somarDias = (dia: string, n: number) =>
  new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const nomeDoDia = (dia: string) =>
  dia === hoje()
    ? 'Hoje'
    : dia === somarDias(hoje(), -1)
      ? 'Ontem'
      : new Date(`${dia}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Tela do caixa: as comandas de cada pedido, para receber e fechar, e o fechamento do dia. */
export default function CaixaTela() {
  const { token, usuario, sair } = useExigirLogin();
  const tema = useTheme();
  const [dia, setDia] = useState(hoje);
  const [dados, setDados] = useState<Caixa | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('aberta');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<'comandas' | 'fechamento'>('comandas');
  const [versao, setVersao] = useState(0);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setDados(await api<Caixa>(`/restaurantes/meu/comandas?dia=${dia}`, { token }));
      setVersao((v) => v + 1);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, dia]);

  useEffect(() => {
    setDados(null);
    carregar();
  }, [carregar]);
  // Pedido novo ou cancelado aparece na hora; sem tempo real, confere a cada 10 segundos.
  const aoVivo = usePedidosAoVivo(token, carregar);
  useIntervalo(carregar, aoVivo ? 60000 : 10000);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados?.comandas ?? [])
      .filter((c) => filtro === 'todas' || c.situacao === filtro)
      .filter(
        (c) =>
          !termo ||
          String(c.numero) === termo.replace(/^#/, '') ||
          c.pedido.numero.toLowerCase() === termo.replace(/^#/, '') ||
          (c.pedido.nomeCliente ?? '').toLowerCase().includes(termo) ||
          (c.pedido.mesa ?? '').toLowerCase() === termo.replace(/^mesa\s*/, ''),
      )
      // Abertas: a mais antiga primeiro (é a que está esperando há mais tempo).
      .sort((a, b) => (filtro === 'aberta' ? a.abertaEm.localeCompare(b.abertaEm) : 0));
  }, [dados, filtro, busca]);

  return (
    <Tela>
      <ThemedText type="subtitle">Caixa</ThemedText>
      <ThemedText themeColor="textSecondary">
        Cada pedido que chega abre uma comanda. Ao receber o pagamento, escolha a forma e feche a comanda.
      </ThemedText>
      {usuario ? (
        <Cartao>
          <View style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <ThemedText type="small" themeColor="textSecondary">
                No caixa agora
              </ThemedText>
              <ThemedText type="smallBold" style={{ color: tema.primary }}>
                {usuario.nome}
                {usuario.papel === 'restaurante' ? ' (dono)' : ''}
              </ThemedText>
            </View>
            <View>
              <Botao titulo="Trocar operador" variante="secundario" onPress={sair} />
            </View>
          </View>
        </Cartao>
      ) : null}
      <Pilulas
        opcoes={[
          { valor: 'comandas', rotulo: 'Comandas' },
          { valor: 'fechamento', rotulo: 'Abrir e fechar o caixa' },
        ]}
        valor={aba}
        aoEscolher={setAba}
      />
      {aba === 'fechamento' ? <FechamentoCaixa token={token} atualizar={versao} /> : null}
      {aba === 'comandas' ? (
        <>

      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <Botao titulo="‹ Dia anterior" variante="secundario" onPress={() => setDia(somarDias(dia, -1))} />
        </View>
        <ThemedText type="smallBold" style={{ minWidth: 90, textAlign: 'center' }}>
          {nomeDoDia(dia)}
        </ThemedText>
        <View style={{ flex: 1 }}>
          <Botao
            titulo="Próximo dia ›"
            variante="secundario"
            desativado={dia >= hoje()}
            onPress={() => setDia(somarDias(dia, 1))}
          />
        </View>
      </View>

      {dados ? <Resumo resumo={dados.resumo} /> : null}

      <Pilulas
        opcoes={FILTROS.map((f) => ({
          ...f,
          rotulo:
            f.valor === 'aberta' && dados ? `${f.rotulo} (${dados.resumo.abertas.quantidade})` : f.rotulo,
        }))}
        valor={filtro}
        aoEscolher={setFiltro}
      />
      <Campo
        rotulo="Buscar"
        placeholder="Nº da comanda, mesa ou nome do cliente"
        value={busca}
        onChangeText={setBusca}
      />
      <Erro mensagem={erro} />
      {!dados && !erro ? <ActivityIndicator /> : null}
      {dados && lista.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          {filtro === 'aberta' ? 'Nenhuma comanda aberta. Tudo recebido!' : 'Nenhuma comanda aqui.'}
        </ThemedText>
      ) : null}
      {lista.map((c) => (
        <CartaoComanda key={c.id} comanda={c} emiteNota={!!dados?.emiteNota} token={token} aoMudar={carregar} />
      ))}
        </>
      ) : null}
    </Tela>
  );
}

function Resumo({ resumo }: { resumo: Caixa['resumo'] }) {
  const formas = Object.entries(resumo.porForma) as [FormaRecebimento | 'nao_informada', { quantidade: number; totalCentavos: number }][];
  return (
    <Cartao>
      <View style={estilos.linha}>
        <View style={{ flex: 1 }}>
          <ThemedText type="small" themeColor="textSecondary">
            A receber
          </ThemedText>
          <ThemedText type="subtitle" style={estilos.valorResumo} numberOfLines={1} adjustsFontSizeToFit>
            {formatarPreco(resumo.abertas.totalCentavos)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {resumo.abertas.quantidade} {resumo.abertas.quantidade === 1 ? 'comanda aberta' : 'comandas abertas'}
          </ThemedText>
        </View>
        <View style={{ flex: 1 }}>
          <ThemedText type="small" themeColor="textSecondary">
            Recebido no dia
          </ThemedText>
          <ThemedText type="subtitle" style={estilos.valorResumo} numberOfLines={1} adjustsFontSizeToFit>
            {formatarPreco(resumo.fechadas.totalCentavos)}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {resumo.fechadas.quantidade} {resumo.fechadas.quantidade === 1 ? 'comanda fechada' : 'comandas fechadas'}
          </ThemedText>
        </View>
      </View>
      {formas.map(([forma, v]) => (
        <View key={forma} style={estilos.linha}>
          <ThemedText type="small" style={{ flex: 1 }}>
            {forma === 'nao_informada' ? 'Forma não informada' : ROTULO_FORMA_RECEBIMENTO[forma]} ({v.quantidade})
          </ThemedText>
          <ThemedText type="smallBold">{formatarPreco(v.totalCentavos)}</ThemedText>
        </View>
      ))}
      {resumo.trocoCentavos > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Troco dado em dinheiro: {formatarPreco(resumo.trocoCentavos)}
        </ThemedText>
      ) : null}
      {resumo.canceladas > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {resumo.canceladas} {resumo.canceladas === 1 ? 'comanda cancelada' : 'comandas canceladas'} com o pedido
        </ThemedText>
      ) : null}
    </Cartao>
  );
}

function CartaoComanda({
  comanda: c,
  emiteNota,
  token,
  aoMudar,
}: {
  comanda: Comanda;
  emiteNota: boolean;
  token: string | null | undefined;
  aoMudar: () => void;
}) {
  const tema = useTheme();
  const pagoPeloApp = c.formaSugerida === 'app';
  const [forma, setForma] = useState<FormaRecebimento | null>(pagoPeloApp ? null : c.formaSugerida);
  const [recebido, setRecebido] = useState('');
  const [cpf, setCpf] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const recebidoCentavos = recebido.trim() ? lerPreco(recebido) : null;
  const troco = recebidoCentavos !== null ? recebidoCentavos - c.valorCentavos : null;
  const p = c.pedido;
  const onde =
    p.modo === 'mesa' ? `Mesa ${p.mesa ?? ''}`.trim() : NOME_ONDE[p.modo];

  async function enviar(caminho: 'fechar' | 'reabrir', corpo?: object) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/comandas/${c.id}/${caminho}`, { metodo: 'POST', token, corpo: corpo ?? {} });
      setRecebido('');
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  function fechar() {
    if (pagoPeloApp) return enviar('fechar');
    if (!forma) return setErro('Escolha como o cliente pagou.');
    if (forma === 'dinheiro' && recebido.trim()) {
      if (recebidoCentavos === null) return setErro('Valor recebido inválido. Ex.: 50,00');
      if (recebidoCentavos < c.valorCentavos) return setErro('O valor recebido é menor que o total.');
    }
    return enviar('fechar', {
      forma,
      ...(emiteNota && cpf ? { cpf } : {}),
      ...(forma === 'dinheiro' && recebidoCentavos !== null ? { recebidoCentavos } : {}),
    });
  }

  const corSituacao = c.situacao === 'aberta' ? tema.primary : c.situacao === 'cancelada' ? tema.danger : tema.textSecondary;
  return (
    <Cartao>
      <View style={estilos.linha}>
        <ThemedText type="subtitle" style={{ flex: 1 }}>
          Comanda {c.numero}
        </ThemedText>
        <ThemedText type="smallBold" style={{ color: corSituacao }}>
          {c.situacao === 'aberta' ? 'Aberta' : c.situacao === 'fechada' ? 'Fechada' : 'Cancelada'}
        </ThemedText>
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {onde}
        {p.nomeCliente ? ` · ${p.nomeCliente}` : ''} · Pedido #{p.numero} · {ROTULO_STATUS[p.status]}
        {c.dia !== hoje() ? ` · aberta em ${new Date(`${c.dia}T12:00:00Z`).toLocaleDateString('pt-BR')}` : ''} às{' '}
        {hora(c.abertaEm)}
      </ThemedText>
      {c.situacao === 'aberta' && c.fechamentoPedidoEm ? (
        <ThemedText type="smallBold" style={{ color: tema.danger }}>
          A mesa pediu para fechar a comanda às {hora(c.fechamentoPedidoEm)}
          {c.formaSugerida ? ` · vai pagar com ${ROTULO_FORMA_RECEBIMENTO[c.formaSugerida]}` : ''}
        </ThemedText>
      ) : null}
      {p.garcom ? (
        <ThemedText type="small" themeColor="textSecondary">
          Garçom: {p.garcom}
        </ThemedText>
      ) : null}

      <View style={{ gap: 2 }}>
        {p.itens.map((i, n) => (
          <View key={n} style={estilos.linha}>
            <ThemedText type="small" style={{ flex: 1 }}>
              {i.quantidade}× {i.nome}
              {i.adicionais ? ` (${i.adicionais})` : ''}
              {i.brinde ? ' · brinde' : ''}
            </ThemedText>
          </View>
        ))}
        {p.taxaEntregaCentavos > 0 ? (
          <View style={estilos.linha}>
            <ThemedText type="small" style={{ flex: 1 }} themeColor="textSecondary">
              Taxa de entrega
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {formatarPreco(p.taxaEntregaCentavos)}
            </ThemedText>
          </View>
        ) : null}
        <View style={estilos.linha}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            Total
          </ThemedText>
          <ThemedText type="smallBold">{formatarPreco(c.valorCentavos)}</ThemedText>
        </View>
      </View>

      {c.situacao === 'aberta' ? (
        <>
          {pagoPeloApp ? (
            <ThemedText type="small" style={{ color: tema.primary }}>
              Já pago pelo app ({p.formaPagamento ? NOME_FORMA_PAGAMENTO[p.formaPagamento] : 'online'}). É só
              conferir e fechar.
            </ThemedText>
          ) : (
            <>
              {p.formaPagamento ? (
                <ThemedText type="small" themeColor="textSecondary">
                  O cliente escolheu: {NOME_FORMA_PAGAMENTO[p.formaPagamento]}
                  {p.trocoParaCentavos ? ` (troco para ${formatarPreco(p.trocoParaCentavos)})` : ''}
                </ThemedText>
              ) : null}
              <Pilulas opcoes={FORMAS} valor={forma} aoEscolher={setForma} desativado={ocupado} />
              {forma === 'dinheiro' ? (
                <>
                  <Campo
                    rotulo="Valor recebido (opcional)"
                    placeholder={p.trocoParaCentavos ? formatarPreco(p.trocoParaCentavos) : 'Ex.: 50,00'}
                    keyboardType="decimal-pad"
                    value={recebido}
                    onChangeText={setRecebido}
                  />
                  {troco !== null && troco >= 0 ? (
                    <ThemedText type="smallBold">Troco: {formatarPreco(troco)}</ThemedText>
                  ) : null}
                </>
              ) : null}
              {emiteNota && p.modo !== 'delivery' ? (
                <Campo
                  rotulo="CPF na nota (opcional)"
                  placeholder="000.000.000-00"
                  keyboardType="number-pad"
                  value={cpf}
                  onChangeText={(v) => setCpf(mascaraCpf(v))}
                />
              ) : null}
            </>
          )}
          <Erro mensagem={erro} />
          <Botao
            titulo={pagoPeloApp ? 'Conferido, fechar comanda' : `Recebido, fechar comanda (${formatarPreco(c.valorCentavos)})`}
            carregando={ocupado}
            desativado={!pagoPeloApp && !forma}
            onPress={fechar}
          />
        </>
      ) : null}

      {c.situacao === 'fechada' ? (
        <>
          <ThemedText type="small">
            {c.forma ? ROTULO_FORMA_RECEBIMENTO[c.forma] : 'Forma não informada'}
            {c.forma === 'dinheiro' && c.recebidoCentavos !== null && c.recebidoCentavos > c.valorCentavos
              ? ` · recebido ${formatarPreco(c.recebidoCentavos)} · troco ${formatarPreco(c.trocoCentavos ?? 0)}`
              : ''}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Fechada {c.fechadaEm ? `às ${hora(c.fechadaEm)}` : ''}
            {c.fechadaPorNome ? ` por ${c.fechadaPorNome}` : ''}
          </ThemedText>
          <Erro mensagem={erro} />
          <Botao titulo="Reabrir comanda" variante="secundario" carregando={ocupado} onPress={() => enviar('reabrir')} />
        </>
      ) : null}

      {c.situacao === 'cancelada' ? (
        <ThemedText type="small" themeColor="textSecondary">
          Cancelada junto com o pedido ({ROTULO_STATUS[p.status].toLowerCase()}). Não há nada a receber.
        </ThemedText>
      ) : null}
      {c.nota ? (
        <NotaDaComanda nota={c.nota} entrega={p.modo === 'delivery'} token={token} aoMudar={aoMudar} />
      ) : null}
    </Cartao>
  );
}

const NOME_ONDE = { delivery: 'Delivery', retirada: 'Retirar na loja', mesa: 'Mesa', balcao: 'Balcão' } as const;

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  valorResumo: { fontSize: 22, lineHeight: 30 },
});
