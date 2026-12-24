import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { GestoresAdmin } from '@/components/gestores-admin';
import { BarrasHorizontais, BarrasVerticais } from '@/components/graficos';
import { Filtro, Numero } from '@/components/painel';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi } from '@/lib/api';
import { formatarData, formatarPreco, mascaraCelular, mascaraCnpj } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type StatusAssinatura = 'aguardando_aprovacao' | 'teste' | 'ativa' | 'carencia' | 'bloqueada';

interface Painel {
  restaurantes: { total: number; pendentes: number; aprovados: number; recusados: number; abertosAgora: number };
  assinaturas: {
    porStatus: Record<StatusAssinatura, number>;
    pagantes: number;
    receitaMensalCentavos: number;
    precoPlanoCentavos: number;
    testesVencendo: { id: string; nome: string; cidade: string; uf: string; fimDoTeste: string }[];
  };
  porLocal: {
    uf: string;
    cidade: string;
    restaurantes: number;
    assinantes: number;
    emTeste: number;
    bloqueados: number;
  }[];
  cadastrosPorMes: { mes: string; cadastros: number }[];
  plataforma: {
    pedidos: number;
    faturamentoCentavos: number;
    pedidosDelivery: number;
    pedidosMesa: number;
    pedidosBalcao: number;
    clientesQueCompraram: number;
    clientesCadastrados: number;
    entregadoresAtivos: number;
  };
  topRestaurantes: {
    id: string;
    nome: string;
    cidade: string;
    uf: string;
    pedidos: number;
    faturamentoCentavos: number;
  }[];
  estados: string[];
}

interface RestauranteAdmin {
  id: string;
  nome: string;
  cnpj: string;
  telefone: string;
  enderecoTexto: string;
  cidade: string;
  uf: string;
  situacao: 'pendente' | 'aprovado' | 'recusado';
  aberto: boolean;
  criadoEm: string;
  assinatura: { status: StatusAssinatura; fimDoTeste: string | null; pagoAte: string | null };
}

const ROTULO_STATUS: Record<StatusAssinatura, string> = {
  aguardando_aprovacao: 'Aguardando aprovação',
  teste: 'Teste grátis',
  ativa: 'Assinante',
  carencia: 'Pagamento atrasado',
  bloqueada: 'Bloqueado',
};
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Área da equipe do PedeAí: números gerenciais e aprovação dos restaurantes. O gestor só consulta. */
export default function AdminTela() {
  const { usuario } = useExigirLogin('admin');
  const [aba, setAba] = useState<'painel' | 'restaurantes' | 'gestores'>('painel');
  const admin = usuario?.papel === 'admin';

  if (usuario && !admin && usuario.papel !== 'gestor') {
    return (
      <Tela>
        <Erro mensagem="Esta área é só para a equipe do PedeAí." />
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Administração</ThemedText>
      {admin ? null : (
        <ThemedText type="small" themeColor="textSecondary">
          Seu acesso é de gestor: você consulta tudo, sem alterar nada.
        </ThemedText>
      )}
      <Filtro
        rotulo="Seção"
        valor={aba}
        aoMudar={setAba}
        opcoes={[
          { valor: 'painel', rotulo: 'Painel' },
          { valor: 'restaurantes', rotulo: 'Restaurantes' },
          ...(admin ? [{ valor: 'gestores' as const, rotulo: 'Gestores' }] : []),
        ]}
      />
      {aba === 'painel' ? (
        <PainelGerencial />
      ) : aba === 'gestores' && admin ? (
        <GestoresAdmin />
      ) : (
        <ListaRestaurantes podeDecidir={admin} />
      )}
    </Tela>
  );
}

function PainelGerencial() {
  const { token } = useExigirLogin('admin');
  const [uf, setUf] = useState('todos');
  const [cidade, setCidade] = useState('todas');
  const [dias, setDias] = useState<'7' | '30' | '90'>('30');
  const [dados, setDados] = useState<Painel | null>(null);
  const [estados, setEstados] = useState<string[]>([]);
  const [cidades, setCidades] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    setCarregando(true);
    setErro(null);
    const q = new URLSearchParams({ dias });
    if (uf !== 'todos') q.set('uf', uf);
    if (cidade !== 'todas') q.set('cidade', cidade);
    try {
      const d = await api<Painel>(`/admin/painel?${q}`, { token });
      setDados(d);
      if (uf === 'todos') setEstados(d.estados);
      if (cidade === 'todas') setCidades(d.porLocal.map((l) => l.cidade));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setCarregando(false);
    }
  }, [token, uf, cidade, dias]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const r = dados;
  return (
    <View style={{ gap: Spacing.three }}>
      <Filtro
        rotulo="Estado"
        valor={uf}
        aoMudar={(v) => {
          setUf(v);
          setCidade('todas');
        }}
        opcoes={[{ valor: 'todos', rotulo: 'Todos os estados' }, ...estados.map((e) => ({ valor: e, rotulo: e }))]}
      />
      {uf !== 'todos' && cidades.length > 1 ? (
        <Filtro
          rotulo="Cidade"
          valor={cidade}
          aoMudar={setCidade}
          opcoes={[{ valor: 'todas', rotulo: 'Todas as cidades' }, ...cidades.map((c) => ({ valor: c, rotulo: c }))]}
        />
      ) : null}
      <Erro mensagem={erro} />
      {!r ? <ActivityIndicator /> : null}
      {r ? (
        <View style={{ gap: Spacing.three, opacity: carregando ? 0.5 : 1 }}>
          <View style={estilos.grade}>
            <Numero
              rotulo="Assinantes pagantes"
              valor={String(r.assinaturas.pagantes)}
              nota={`de ${plural(r.restaurantes.aprovados, 'aprovado', 'aprovados')}`}
            />
            <Numero
              rotulo="Receita mensal"
              valor={formatarPreco(r.assinaturas.receitaMensalCentavos)}
              nota={`${r.assinaturas.pagantes} × ${formatarPreco(r.assinaturas.precoPlanoCentavos)}`}
            />
            <Numero
              rotulo="Em teste grátis"
              valor={String(r.assinaturas.porStatus.teste)}
              nota={
                r.assinaturas.testesVencendo.length
                  ? `${r.assinaturas.testesVencendo.length} vencem em 7 dias`
                  : undefined
              }
            />
            <Numero rotulo="Aguardando aprovação" valor={String(r.restaurantes.pendentes)} />
            <Numero
              rotulo="Pagamento atrasado"
              valor={String(r.assinaturas.porStatus.carencia)}
              nota="carência de 3 dias"
            />
            <Numero rotulo="Bloqueados" valor={String(r.assinaturas.porStatus.bloqueada)} />
          </View>

          <Cartao>
            <ThemedText type="smallBold">Restaurantes por situação da assinatura</ThemedText>
            <BarrasHorizontais
              titulo="Restaurantes por situação da assinatura"
              barras={(['ativa', 'teste', 'aguardando_aprovacao', 'carencia', 'bloqueada'] as const).map((s) => ({
                chave: s,
                rotulo: ROTULO_STATUS[s],
                valor: r.assinaturas.porStatus[s],
                detalhe: String(r.assinaturas.porStatus[s]),
              }))}
            />
          </Cartao>

          {r.assinaturas.testesVencendo.length ? (
            <Cartao>
              <ThemedText type="smallBold">Teste grátis acabando (próximos 7 dias)</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Bom momento para ligar e ajudar a assinar.
              </ThemedText>
              {r.assinaturas.testesVencendo.map((t) => (
                <ThemedText key={t.id} type="small">
                  {t.nome} · {t.cidade}/{t.uf} · até {formatarData(t.fimDoTeste)}
                </ThemedText>
              ))}
            </Cartao>
          ) : null}

          <Cartao>
            <ThemedText type="smallBold">Por estado e cidade</ThemedText>
            <View style={estilos.linhaTabela}>
              <ThemedText type="smallBold" style={{ flex: 2 }}>
                Cidade
              </ThemedText>
              <ThemedText type="smallBold" style={estilos.num}>
                Lojas
              </ThemedText>
              <ThemedText type="smallBold" style={estilos.num}>
                Assin.
              </ThemedText>
              <ThemedText type="smallBold" style={estilos.num}>
                Teste
              </ThemedText>
            </View>
            {r.porLocal.length === 0 ? (
              <ThemedText type="small" themeColor="textSecondary">
                Nenhum restaurante.
              </ThemedText>
            ) : null}
            {r.porLocal.map((l) => (
              <View key={`${l.uf}-${l.cidade}`} style={estilos.linhaTabela}>
                <ThemedText type="small" style={{ flex: 2 }}>
                  {l.cidade}/{l.uf}
                </ThemedText>
                <ThemedText type="small" style={estilos.num}>
                  {l.restaurantes}
                </ThemedText>
                <ThemedText type="small" style={estilos.num}>
                  {l.assinantes}
                </ThemedText>
                <ThemedText type="small" style={estilos.num}>
                  {l.emTeste}
                </ThemedText>
              </View>
            ))}
          </Cartao>

          <Cartao>
            <ThemedText type="smallBold">Novos cadastros por mês</ThemedText>
            <BarrasVerticais
              titulo="Novos cadastros por mês"
              altura={120}
              formatarEixo={(v) => plural(v, 'cadastro', 'cadastros')}
              barras={r.cadastrosPorMes.map((m) => ({
                chave: m.mes,
                rotulo: `${MESES[Number(m.mes.slice(5, 7)) - 1]}/${m.mes.slice(2, 4)}`,
                valor: m.cadastros,
                detalhe: plural(m.cadastros, 'cadastro', 'cadastros'),
              }))}
            />
          </Cartao>

          <Cartao>
            <View style={{ gap: Spacing.two }}>
              <ThemedText type="smallBold">Uso da plataforma</ThemedText>
              <Filtro
                rotulo="Período"
                valor={dias}
                aoMudar={setDias}
                opcoes={[
                  { valor: '7', rotulo: '7 dias' },
                  { valor: '30', rotulo: '30 dias' },
                  { valor: '90', rotulo: '90 dias' },
                ]}
              />
            </View>
            <View style={estilos.grade}>
              <Numero
                rotulo="Pedidos"
                valor={String(r.plataforma.pedidos)}
                nota={`${r.plataforma.pedidosDelivery} delivery · ${r.plataforma.pedidosMesa} mesa · ${r.plataforma.pedidosBalcao} balcão`}
                pequeno
              />
              <Numero
                rotulo="Vendido pelos restaurantes"
                valor={formatarPreco(r.plataforma.faturamentoCentavos)}
                pequeno
              />
              <Numero
                rotulo="Clientes que compraram"
                valor={String(r.plataforma.clientesQueCompraram)}
                nota={`${r.plataforma.clientesCadastrados} cadastrados no total`}
                pequeno
              />
              <Numero rotulo="Entregadores ativos" valor={String(r.plataforma.entregadoresAtivos)} pequeno />
            </View>
            {r.topRestaurantes.length ? (
              <>
                <ThemedText type="smallBold">Restaurantes que mais vendem</ThemedText>
                <BarrasHorizontais
                  titulo="Restaurantes que mais vendem"
                  barras={r.topRestaurantes.map((t) => ({
                    chave: t.id,
                    rotulo: `${t.nome} (${t.cidade})`,
                    valor: t.faturamentoCentavos,
                    detalhe: `${formatarPreco(t.faturamentoCentavos)} · ${plural(t.pedidos, 'pedido', 'pedidos')}`,
                  }))}
                />
              </>
            ) : null}
          </Cartao>
        </View>
      ) : null}
    </View>
  );
}

function ListaRestaurantes({ podeDecidir }: { podeDecidir: boolean }) {
  const { token } = useExigirLogin('admin');
  const tema = useTheme();
  const [situacao, setSituacao] = useState<'pendente' | 'aprovado' | 'recusado' | 'todas'>('pendente');
  const [status, setStatus] = useState<StatusAssinatura | 'todos'>('todos');
  const [uf, setUf] = useState('todos');
  const [lista, setLista] = useState<RestauranteAdmin[] | null>(null);
  const [estados, setEstados] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    setErro(null);
    const q = new URLSearchParams();
    if (situacao !== 'todas') q.set('situacao', situacao);
    if (status !== 'todos') q.set('status', status);
    if (uf !== 'todos') q.set('uf', uf);
    try {
      const l = await api<RestauranteAdmin[]>(`/admin/restaurantes?${q}`, { token });
      setLista(l);
      if (uf === 'todos') setEstados((e) => [...new Set([...e, ...l.map((r) => r.uf)])].sort());
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token, situacao, status, uf]);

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

  const corStatus = useMemo(
    () => ({
      aguardando_aprovacao: tema.textSecondary,
      teste: tema.primary,
      ativa: tema.success,
      carencia: tema.danger,
      bloqueada: tema.danger,
    }),
    [tema],
  );

  return (
    <View style={{ gap: Spacing.three }}>
      <Filtro
        rotulo="Cadastro"
        valor={situacao}
        aoMudar={setSituacao}
        opcoes={[
          { valor: 'pendente', rotulo: 'Aguardando' },
          { valor: 'aprovado', rotulo: 'Aprovados' },
          { valor: 'recusado', rotulo: 'Recusados' },
          { valor: 'todas', rotulo: 'Todos' },
        ]}
      />
      {situacao === 'aprovado' || situacao === 'todas' ? (
        <Filtro
          rotulo="Assinatura"
          valor={status}
          aoMudar={setStatus}
          opcoes={[
            { valor: 'todos', rotulo: 'Qualquer assinatura' },
            { valor: 'ativa', rotulo: 'Assinantes' },
            { valor: 'teste', rotulo: 'Teste grátis' },
            { valor: 'carencia', rotulo: 'Atrasados' },
            { valor: 'bloqueada', rotulo: 'Bloqueados' },
          ]}
        />
      ) : null}
      {estados.length > 1 ? (
        <Filtro
          rotulo="Estado"
          valor={uf}
          aoMudar={setUf}
          opcoes={[{ valor: 'todos', rotulo: 'Todos os estados' }, ...estados.map((e) => ({ valor: e, rotulo: e }))]}
        />
      ) : null}
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? <ThemedText themeColor="textSecondary">Nenhum restaurante aqui.</ThemedText> : null}
      {lista?.map((r) => (
        <Cartao key={r.id}>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <ThemedText type="smallBold" style={{ flex: 1 }}>
              {r.nome}
            </ThemedText>
            <ThemedText type="small" style={{ color: corStatus[r.assinatura.status] }}>
              {r.situacao === 'recusado' ? 'Recusado' : ROTULO_STATUS[r.assinatura.status]}
            </ThemedText>
          </View>
          <ThemedText type="small">
            {r.cidade}/{r.uf} · CNPJ {mascaraCnpj(r.cnpj)}
          </ThemedText>
          <ThemedText type="small">Celular: {mascaraCelular(r.telefone.replace('+55', ''))}</ThemedText>
          <ThemedText type="small">Endereço: {r.enderecoTexto}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Cadastrado em {formatarData(r.criadoEm)}
            {r.assinatura.status === 'teste' && r.assinatura.fimDoTeste
              ? ` · teste até ${formatarData(r.assinatura.fimDoTeste)}`
              : ''}
            {r.assinatura.pagoAte && r.assinatura.status !== 'teste'
              ? ` · pago até ${formatarData(r.assinatura.pagoAte)}`
              : ''}
          </ThemedText>
          {podeDecidir && r.situacao !== 'aprovado' ? (
            <Botao titulo="Aprovar" carregando={ocupado === r.id} onPress={() => decidir(r.id, 'aprovar')} />
          ) : null}
          {podeDecidir && r.situacao !== 'recusado' ? (
            <Botao
              titulo={r.situacao === 'aprovado' ? 'Suspender' : 'Recusar'}
              variante="secundario"
              desativado={ocupado === r.id}
              onPress={() => decidir(r.id, 'recusar')}
            />
          ) : null}
        </Cartao>
      ))}
    </View>
  );
}

const estilos = StyleSheet.create({
  grade: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  linhaTabela: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  num: { flex: 1, textAlign: 'right' },
});
