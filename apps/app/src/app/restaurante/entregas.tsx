import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Pedido, ROTULO_STATUS, resumoPagamento } from '@/lib/api';
import { formatarPreco } from '@/lib/formatar';
import { abrirMapa, ligar } from '@/lib/mapa';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';

/** Resposta de GET /restaurantes/meu/entregas: todas as entregas do dia, só para o dono. */
interface PainelEntregas {
  dia: string;
  resumo: { aguardando: number; emRota: number; entregues: number; canceladas: number; taxasCentavos: number };
  entregadores: {
    id: string;
    nome: string;
    ativo: boolean;
    emRota: number;
    entregues: number;
    taxasCentavos: number;
  }[];
  entregas: (Pedido & { entregadorId: string | null })[];
}

const DIA_MS = 24 * 60 * 60 * 1000;
const FUSO_MS = 3 * 60 * 60 * 1000;
/** Dia de Brasília (AAAA-MM-DD), o mesmo que a API usa. */
const diaDe = (instante: number) => new Date(instante - FUSO_MS).toISOString().slice(0, 10);
const somarDias = (dia: string, n: number) => diaDe(Date.parse(`${dia}T12:00:00Z`) + FUSO_MS + n * DIA_MS);
const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function rotuloDia(dia: string, hoje: string) {
  if (dia === hoje) return 'Hoje';
  if (dia === somarDias(hoje, -1)) return 'Ontem';
  const [a, m, d] = dia.split('-');
  return `${d}/${m}/${a}`;
}

/**
 * Entregas do restaurante, no painel do dono: todas as entregas do dia, de todos os entregadores, com o resumo de
 * cada um. O dono escolhe o entregador e confirma daqui; quem marca que saiu é o entregador. Cada entregador vê só as dele em "Minhas entregas".
 */
export default function EntregasTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [diaDeHoje] = useState(() => diaDe(Date.now()));
  const [dia, setDia] = useState(diaDeHoje);
  const [dados, setDados] = useState<PainelEntregas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<string>('todos');

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const d = await api<PainelEntregas>(`/restaurantes/meu/entregas?dia=${dia}`, { token });
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, dia]);

  useFocusEffect(
    useCallback(() => {
      carregar();
    }, [carregar]),
  );
  const hoje = dia === diaDeHoje;
  useIntervalo(carregar, 15000, !!token && hoje);

  function mudarDia(n: number) {
    setDados(null);
    setDia((d) => somarDias(d, n));
  }

  const visiveis =
    dados?.entregas.filter((e) =>
      filtro === 'todos' ? true : filtro === 'sem' ? !e.entregadorId : e.entregadorId === filtro,
    ) ?? [];
  const prontas = visiveis.filter((e) => e.status === 'pronto');
  const naCozinha = visiveis.filter((e) => ['pago', 'recebido', 'aceito', 'em_preparo'].includes(e.status));
  const emRota = visiveis.filter((e) => e.status === 'em_rota');
  const entregues = visiveis.filter((e) => e.status === 'entregue');
  const canceladas = visiveis.filter((e) => e.status === 'cancelado' || e.status === 'recusado');
  const ativos = dados?.entregadores.filter((e) => e.ativo) ?? [];

  return (
    <Tela>
      <ThemedText type="subtitle">Entregas</ThemedText>
      <ThemedText themeColor="textSecondary">
        Você vê as entregas de todos os entregadores. Cada entregador vê só as dele, em Minhas entregas.
      </ThemedText>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <BotaoDia texto="‹" rotulo="Dia anterior" onPress={() => mudarDia(-1)} />
        <ThemedText type="smallBold" style={{ flex: 1, textAlign: 'center' }}>
          {rotuloDia(dia, diaDeHoje)}
        </ThemedText>
        <BotaoDia texto="›" rotulo="Próximo dia" desativado={hoje} onPress={() => mudarDia(1)} />
      </View>

      <Erro mensagem={erro} />
      {!dados && !erro ? <ActivityIndicator /> : null}

      {dados ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            <Numero titulo="Aguardando" valor={String(dados.resumo.aguardando)} cor={tema.textSecondary} />
            <Numero titulo="Em rota" valor={String(dados.resumo.emRota)} cor={tema.primary} />
            <Numero titulo="Entregues" valor={String(dados.resumo.entregues)} cor={tema.success} />
            <Numero titulo="Taxas recebidas" valor={formatarPreco(dados.resumo.taxasCentavos)} cor={tema.text} />
          </View>

          {dados.entregadores.length > 0 ? (
            <Cartao>
              <ThemedText type="smallBold">Por entregador</ThemedText>
              {dados.entregadores.map((e) => (
                <Pressable
                  key={e.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Ver valores a receber de ${e.nome}`}
                  onPress={() =>
                    router.push({ pathname: '/restaurante/entregador-extrato', params: { id: e.id, nome: e.nome } })
                  }
                  style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: Spacing.one }}>
                  <ThemedText type="small" style={{ flex: 1 }}>
                    {e.nome}
                    {e.ativo ? '' : ' (saiu da equipe)'}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {e.emRota > 0 ? `${e.emRota} em rota · ` : ''}
                    {e.entregues} {e.entregues === 1 ? 'entregue' : 'entregues'} · {formatarPreco(e.taxasCentavos)}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: tema.primary }}>
                    ›
                  </ThemedText>
                </Pressable>
              ))}
              <ThemedText type="small" themeColor="textSecondary">
                Toque no entregador para ver o valor de cada entrega e o total a receber por período.
              </ThemedText>
            </Cartao>
          ) : (
            <Cartao>
              <ThemedText type="small" themeColor="textSecondary">
                Nenhum entregador cadastrado. Cadastre em Profissionais, com a função Entregador.
              </ThemedText>
              <Botao
                titulo="Cadastrar entregador"
                variante="secundario"
                onPress={() => router.push('/restaurante/funcionarios')}
              />
            </Cartao>
          )}

          {dados.entregas.length > 0 && dados.entregadores.length > 0 ? (
            <Pilulas
              opcoes={[
                { valor: 'todos', rotulo: 'Todas' },
                ...dados.entregadores.map((e) => ({ valor: e.id, rotulo: e.nome })),
                { valor: 'sem', rotulo: 'Sem entregador' },
              ]}
              valor={filtro}
              aoEscolher={setFiltro}
            />
          ) : null}

          {dados.entregas.length === 0 ? (
            <ThemedText themeColor="textSecondary">
              {hoje ? 'Nenhuma entrega hoje ainda.' : 'Nenhuma entrega neste dia.'}
            </ThemedText>
          ) : visiveis.length === 0 ? (
            <ThemedText themeColor="textSecondary">Nenhuma entrega com este filtro.</ThemedText>
          ) : null}

          <Secao titulo="Prontas para sair" lista={prontas}>
            {(e) => (
              <CartaoEntrega key={e.id} entrega={e} token={token!} entregadores={ativos} aoMudar={carregar} />
            )}
          </Secao>
          <Secao titulo="Em rota" lista={emRota}>
            {(e) => <CartaoEntrega key={e.id} entrega={e} token={token!} entregadores={ativos} aoMudar={carregar} />}
          </Secao>
          <Secao titulo="Na cozinha" lista={naCozinha}>
            {(e) => <CartaoResumo key={e.id} entrega={e} />}
          </Secao>
          <Secao titulo="Entregues" lista={entregues}>
            {(e) => <CartaoResumo key={e.id} entrega={e} />}
          </Secao>
          <Secao titulo="Canceladas" lista={canceladas}>
            {(e) => <CartaoResumo key={e.id} entrega={e} />}
          </Secao>
        </>
      ) : null}
    </Tela>
  );
}

type Entrega = PainelEntregas['entregas'][number];

function Secao({
  titulo,
  lista,
  children,
}: {
  titulo: string;
  lista: Entrega[];
  children: (e: Entrega) => React.ReactNode;
}) {
  if (lista.length === 0) return null;
  return (
    <>
      <ThemedText type="smallBold">
        {titulo} ({lista.length})
      </ThemedText>
      {lista.map(children)}
    </>
  );
}

function BotaoDia({
  texto,
  rotulo,
  desativado,
  onPress,
}: {
  texto: string;
  rotulo: string;
  desativado?: boolean;
  onPress: () => void;
}) {
  const tema = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      disabled={desativado}
      onPress={onPress}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: tema.border,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: desativado ? 0.35 : 1,
      }}>
      <ThemedText type="subtitle" style={{ fontSize: 24, lineHeight: 28 }}>
        {texto}
      </ThemedText>
    </Pressable>
  );
}

function Numero({ titulo, valor, cor }: { titulo: string; valor: string; cor: string }) {
  const tema = useTheme();
  return (
    <View
      style={{
        width: '48%',
        flexGrow: 1,
        borderRadius: 16,
        padding: Spacing.three,
        backgroundColor: tema.backgroundElement,
        gap: 2,
      }}>
      <ThemedText type="small" themeColor="textSecondary">
        {titulo}
      </ThemedText>
      <ThemedText type="subtitle" style={{ color: cor, fontSize: 24, lineHeight: 30 }}>
        {valor}
      </ThemedText>
    </View>
  );
}

/** Entregues, canceladas e as que ainda estão na cozinha: só para consulta. */
function CartaoResumo({ entrega }: { entrega: Entrega }) {
  const tema = useTheme();
  const cor =
    entrega.status === 'entregue'
      ? tema.success
      : entrega.status === 'cancelado' || entrega.status === 'recusado'
        ? tema.danger
        : tema.textSecondary;
  return (
    <Cartao>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          #{entrega.numero} · {hora(entrega.criadoEm)}
        </ThemedText>
        <ThemedText type="small" style={{ color: cor }}>
          {ROTULO_STATUS[entrega.status]}
        </ThemedText>
      </View>
      {entrega.nomeCliente ? <ThemedText type="small">{entrega.nomeCliente}</ThemedText> : null}
      <ThemedText type="small" themeColor="textSecondary">
        {entrega.enderecoEntrega}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {entrega.entregador ? `Entregador: ${entrega.entregador.nome} · ` : ''}
        Taxa {formatarPreco(entrega.taxaEntregaCentavos)} · Total {formatarPreco(entrega.totalCentavos)}
      </ThemedText>
    </Cartao>
  );
}

/** Prontas e em rota: o dono escolhe ou troca o entregador, ou confirma a entrega com o código do cliente. Só o entregador marca que saiu. */
function CartaoEntrega({
  entrega,
  token,
  entregadores,
  aoMudar,
}: {
  entrega: Entrega;
  token: string;
  entregadores: PainelEntregas['entregadores'];
  aoMudar: () => void;
}) {
  const tema = useTheme();
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(caminho: string, corpo: Record<string, string | null>) {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/restaurantes/meu/pedidos/${entrega.id}/${caminho}`, { metodo: 'POST', token, corpo });
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  const localizacao = entrega.entregador?.localizacao;
  return (
    <Cartao>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          #{entrega.numero} · {hora(entrega.criadoEm)}
        </ThemedText>
        <ThemedText type="small" style={{ color: tema.primary }}>
          {ROTULO_STATUS[entrega.status]}
        </ThemedText>
      </View>
      {entrega.nomeCliente ? <ThemedText type="small">{entrega.nomeCliente}</ThemedText> : null}
      <ThemedText type="small" themeColor="textSecondary">
        {entrega.enderecoEntrega}
        {entrega.complementoEntrega ? ` · ${entrega.complementoEntrega}` : ''}
      </ThemedText>
      {resumoPagamento(entrega) ? <ThemedText type="small">{resumoPagamento(entrega)}</ThemedText> : null}
      <ThemedText type="small" themeColor="textSecondary">
        {entrega.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}
      </ThemedText>

      {entrega.status === 'em_rota' && entrega.entregador ? (
        <>
          <ThemedText type="small">
            Com {entrega.entregador.nome}
            {entrega.entregador.modeloMoto
              ? ` (${[entrega.entregador.marcaMoto, entrega.entregador.modeloMoto].filter(Boolean).join(' ')})`
              : ''}
          </ThemedText>
          {localizacao ? (
            <Botao
              titulo={`Ver onde ${entrega.entregador.nome.split(' ')[0]} está`}
              variante="secundario"
              onPress={() =>
                abrirMapa(entrega.enderecoEntrega ?? '', {
                  latitude: localizacao.latitude,
                  longitude: localizacao.longitude,
                })
              }
            />
          ) : null}
          <Botao
            titulo={`Ligar para ${entrega.entregador.nome.split(' ')[0]}`}
            variante="secundario"
            onPress={() => ligar(entrega.entregador!.telefone)}
          />
          <Campo
            rotulo="Código de entrega"
            dica="Se precisar confirmar por aqui: o código de 4 números que o cliente vê no app."
            keyboardType="number-pad"
            maxLength={4}
            value={codigo}
            onChangeText={(t) => setCodigo(t.replace(/\D/g, ''))}
          />
          <Botao
            titulo="Confirmar entrega"
            carregando={ocupado}
            desativado={codigo.length !== 4}
            onPress={() => enviar('status', { status: 'entregue', codigoEntrega: codigo })}
          />
        </>
      ) : null}

      {entrega.status === 'pronto' ? (
        entregadores.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Cadastre um entregador em Profissionais para despachar.
          </ThemedText>
        ) : (
          <>
            <ThemedText type="smallBold">Quem vai entregar?</ThemedText>
            <Pilulas
              opcoes={entregadores.map((e) => ({ valor: e.id, rotulo: e.nome }))}
              valor={entrega.entregadorId}
              aoEscolher={(id) => enviar('entregador', { entregadorId: id })}
              desativado={ocupado}
            />
            <ThemedText type="small" themeColor="textSecondary">
              {entrega.entregador
                ? `${entrega.entregador.nome} foi avisado. Ele marca "Saiu para entrega" no app dele.`
                : 'Escolha quem vai levar: o entregador recebe um aviso e marca "Saiu para entrega" no app dele.'}
            </ThemedText>
          </>
        )
      ) : null}
      <Erro mensagem={erro} />
    </Cartao>
  );
}
