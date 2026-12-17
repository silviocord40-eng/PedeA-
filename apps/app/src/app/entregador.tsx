import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  ErroApi,
  type FormaPagamento,
  NOME_FORMA_PAGAMENTO,
  pagaNaEntrega,
  type Pedido,
  resumoPagamento,
} from '@/lib/api';
import { avisar, pedirPermissao, podePedirPermissao } from '@/lib/avisar';
import { formatarData } from '@/lib/formatar';
import { useEnviarLocalizacao } from '@/lib/localizacao';
import { abrirMapa, ligar } from '@/lib/mapa';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useIntervalo } from '@/lib/use-intervalo';

type Entrega = Pedido & { restaurante: string; enderecoRestaurante: string };

/** Formas que o entregador pode receber na porta do cliente. */
const FORMAS_NA_ENTREGA: FormaPagamento[] = ['dinheiro', 'pix_entrega', 'debito', 'credito_entrega'];
const nomeMinusculo = (f: FormaPagamento) => (f === 'pix_entrega' ? 'Pix' : NOME_FORMA_PAGAMENTO[f].toLowerCase());

/** Tela do entregador: entregas que o restaurante mandou para ele. */
export default function EntregadorTela() {
  const { token } = useExigirLogin('entregador');
  const tema = useTheme();
  const [lista, setLista] = useState<Entrega[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [novas, setNovas] = useState<string[]>([]);
  const [permissao, setPermissao] = useState(podePedirPermissao());
  const conhecidas = useRef<Set<string> | null>(null);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const l = await api<Entrega[]>('/entregador/entregas', { token });
      // Avisa (no navegador) quando um pedido dele fica pronto para buscar ou sai para entrega.
      const avisaveis = l.filter((e) => e.status === 'pronto' || e.status === 'em_rota');
      const chave = (e: Entrega) => `${e.id}:${e.status}`;
      if (conhecidas.current) {
        const chegaram = avisaveis.filter((e) => !conhecidas.current!.has(chave(e)));
        for (const e of chegaram)
          if (e.status === 'pronto')
            avisar(`Pedido #${e.numero} pronto para buscar`, `${e.restaurante} → ${e.enderecoEntrega ?? ''}`, { som: true });
          else if (!conhecidas.current.has(`${e.id}:pronto`))
            avisar(`Nova entrega #${e.numero}`, `${e.restaurante} → ${e.enderecoEntrega ?? ''}`);
        if (chegaram.length) setNovas((n) => [...n, ...chegaram.map((e) => e.id)]);
      }
      conhecidas.current = new Set(avisaveis.map(chave));
      setLista(l);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  // Até termos notificação push, a tela confere novas entregas a cada 10 segundos.
  useIntervalo(carregar, 10000);

  const emRota = lista?.filter((e) => e.status === 'em_rota') ?? [];
  const paraBuscar = lista?.filter((e) => e.status === 'pronto') ?? [];
  const naCozinha = lista?.filter((e) => e.status === 'recebido' || e.status === 'aceito' || e.status === 'em_preparo') ?? [];
  const feitas = lista?.filter((e) => e.status === 'entregue') ?? [];
  const gps = useEnviarLocalizacao(emRota.length > 0, token);

  return (
    <Tela>
      <ThemedText type="subtitle">Minhas entregas</ThemedText>
      <Botao
        titulo="Taxas e total a receber"
        variante="secundario"
        onPress={() => router.push('/entregador-a-receber')}
      />
      {permissao ? (
        <Cartao>
          <ThemedText type="small">Quer ser avisado quando chegar uma entrega nova?</ThemedText>
          <Botao
            titulo="Ativar avisos"
            onPress={async () => {
              await pedirPermissao();
              setPermissao(false);
            }}
          />
        </Cartao>
      ) : null}
      {gps !== 'desligado' ? (
        <ThemedText
          type="small"
          style={{ color: gps === 'enviando' ? tema.success : gps === 'pedindo' ? tema.textSecondary : tema.danger }}>
          {
            {
              pedindo: 'Ligando o GPS…',
              enviando: 'Sua localização está sendo enviada ao cliente.',
              negado: 'Permita o acesso à localização para o cliente acompanhar a entrega.',
              erro: 'Não foi possível enviar sua localização. Confira o GPS e a internet.',
            }[gps]
          }
        </ThemedText>
      ) : null}
      <Erro mensagem={erro} />
      {!lista && !erro ? <ActivityIndicator /> : null}
      {lista && emRota.length + paraBuscar.length + naCozinha.length === 0 ? (
        <ThemedText themeColor="textSecondary">
          Nenhuma entrega agora. Quando o restaurante escolher você para um pedido, ele aparece aqui.
        </ThemedText>
      ) : null}
      {paraBuscar.map((e) => (
        <CartaoParaBuscar
          key={e.id}
          entrega={e}
          nova={novas.includes(e.id)}
          token={token!}
          aoSair={() => {
            setNovas((n) => n.filter((id) => id !== e.id));
            carregar();
          }}
        />
      ))}
      {naCozinha.length > 0 ? (
        <>
          <ThemedText type="smallBold">Na cozinha</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Você vai levar estes pedidos. Avisamos quando ficarem prontos.
          </ThemedText>
          {naCozinha.map((e) => (
            <Cartao key={e.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                <ThemedText type="smallBold" style={{ flex: 1 }}>
                  Pedido #{e.numero} · {e.restaurante}
                </ThemedText>
                <Selo texto={e.status === 'em_preparo' ? 'Em preparo' : e.status === 'recebido' ? 'Recebido' : 'Na fila'} cor={tema.textSecondary} />
              </View>
              <ThemedText type="small" themeColor="textSecondary">
                {e.enderecoEntrega}
              </ThemedText>
            </Cartao>
          ))}
        </>
      ) : null}
      {emRota.map((e) => (
        <CartaoEntrega
          key={e.id}
          entrega={e}
          nova={novas.includes(e.id)}
          token={token!}
          aoEntregar={() => {
            setNovas((n) => n.filter((id) => id !== e.id));
            carregar();
          }}
        />
      ))}
      {feitas.length > 0 ? (
        <>
          <ThemedText type="smallBold">Entregues hoje</ThemedText>
          {feitas.map((e) => (
            <Cartao key={e.id}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                <ThemedText type="smallBold" style={{ flex: 1 }}>
                  Pedido #{e.numero}
                </ThemedText>
                <Selo texto="✓ Entregue" cor={tema.success} />
              </View>
              {e.nomeCliente ? <ThemedText type="small">{e.nomeCliente}</ThemedText> : null}
              <ThemedText type="small" themeColor="textSecondary">
                {e.enderecoEntrega}
              </ThemedText>
            </Cartao>
          ))}
        </>
      ) : null}
      <View style={{ height: Spacing.two, backgroundColor: tema.background }} />
    </Tela>
  );
}

function CartaoEntrega({
  entrega,
  nova,
  token,
  aoEntregar,
}: {
  entrega: Entrega;
  nova: boolean;
  token: string;
  aoEntregar: () => void;
}) {
  const tema = useTheme();
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Vem marcada a forma que o cliente escolheu no pedido; se ele quiser pagar de outro jeito, o entregador troca.
  const cobrarNaEntrega = pagaNaEntrega(entrega.formaPagamento);
  const [forma, setForma] = useState<FormaPagamento | null>(entrega.formaPagamento);
  const trocou = cobrarNaEntrega && forma !== entrega.formaPagamento;

  async function confirmar() {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/entregador/entregas/${entrega.id}/entregue`, {
        metodo: 'POST',
        token,
        corpo: { codigoEntrega: codigo, ...(trocou && forma ? { formaPagamento: forma } : {}) },
      });
      aoEntregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      {nova ? (
        <ThemedText type="smallBold" style={{ color: tema.primary }}>
          Entrega nova!
        </ThemedText>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          Pedido #{entrega.numero} · {entrega.restaurante}
        </ThemedText>
        <Selo texto="Saiu para entrega" cor={tema.primary} />
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {formatarData(entrega.criadoEm)}
      </ThemedText>
      {entrega.nomeCliente ? (
        <>
          <ThemedText type="smallBold">Cliente</ThemedText>
          <ThemedText>{entrega.nomeCliente}</ThemedText>
        </>
      ) : null}
      <ThemedText type="smallBold">Entregar em</ThemedText>
      <ThemedText>{entrega.enderecoEntrega}</ThemedText>
      {entrega.complementoEntrega ? <ThemedText>{entrega.complementoEntrega}</ThemedText> : null}
      {entrega.latitudeEntrega != null ? (
        <ThemedText type="small" style={{ color: tema.success }}>
          ✓ O cliente marcou o local exato no mapa
        </ThemedText>
      ) : null}
      <Botao
        titulo="Abrir no Maps"
        onPress={() =>
          entrega.enderecoEntrega &&
          abrirMapa(entrega.enderecoEntrega, { latitude: entrega.latitudeEntrega, longitude: entrega.longitudeEntrega })
        }
      />
      {entrega.telefoneCliente ? (
        <Botao titulo="Ligar para o cliente" variante="secundario" onPress={() => ligar(entrega.telefoneCliente!)} />
      ) : null}
      {resumoPagamento(entrega) ? (
        <>
          <ThemedText type="smallBold">Pagamento</ThemedText>
          <ThemedText>
            {resumoPagamento({
              ...entrega,
              formaPagamento: cobrarNaEntrega ? forma : entrega.formaPagamento,
              trocoParaCentavos: trocou ? null : entrega.trocoParaCentavos,
            })}
          </ThemedText>
        </>
      ) : null}
      {cobrarNaEntrega ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            O cliente escolheu {nomeMinusculo(entrega.formaPagamento!)}. Se ele quiser pagar de
            outro jeito, troque aqui:
          </ThemedText>
          <Pilulas
            opcoes={FORMAS_NA_ENTREGA.map((f) => ({ valor: f, rotulo: NOME_FORMA_PAGAMENTO[f] }))}
            valor={forma}
            aoEscolher={setForma}
            desativado={ocupado}
          />
          {trocou ? (
            <ThemedText type="small" style={{ color: tema.primary }}>
              Forma de pagamento trocada. O restaurante vai ver {nomeMinusculo(forma!)} no caixa.
            </ThemedText>
          ) : null}
        </>
      ) : null}
      <ThemedText type="smallBold">Produtos</ThemedText>
      {entrega.itens.map((i, n) => (
        <ThemedText key={n} type="small">
          {i.quantidade}× {i.nome}
          {i.adicionais ? ` (${i.adicionais})` : ''}
          {i.brinde ? ' · brinde' : ''}
        </ThemedText>
      ))}
      {entrega.observacao ? <ThemedText type="small">Obs.: {entrega.observacao}</ThemedText> : null}
      {pagaNaEntrega(entrega.formaPagamento) ? null : (
        <ThemedText type="small" themeColor="textSecondary">
          Já pago pelo app. Não cobre nada do cliente.
        </ThemedText>
      )}
      <Campo
        rotulo="Código de entrega"
        dica="Peça ao cliente o código de 4 números que aparece no app dele."
        keyboardType="number-pad"
        maxLength={4}
        value={codigo}
        onChangeText={(t) => setCodigo(t.replace(/\D/g, ''))}
      />
      <Erro mensagem={erro} />
      <Botao titulo="Confirmar entrega" carregando={ocupado} desativado={codigo.length !== 4} onPress={confirmar} />
    </Cartao>
  );
}

/** Pedido pronto no restaurante, esperando o entregador escolhido buscar. */
function CartaoParaBuscar({
  entrega,
  nova,
  token,
  aoSair,
}: {
  entrega: Entrega;
  nova: boolean;
  token: string;
  aoSair: () => void;
}) {
  const tema = useTheme();
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function sair() {
    setErro(null);
    setOcupado(true);
    try {
      await api(`/entregador/entregas/${entrega.id}/saiu`, { metodo: 'POST', token });
      aoSair();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      {nova ? (
        <ThemedText type="smallBold" style={{ color: tema.primary }}>
          Pronto para buscar!
        </ThemedText>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <ThemedText type="smallBold" style={{ flex: 1 }}>
          Pedido #{entrega.numero} · {entrega.restaurante}
        </ThemedText>
        <Selo texto="Pronto" cor={tema.success} />
      </View>
      <ThemedText type="smallBold">Buscar em</ThemedText>
      <ThemedText>{entrega.enderecoRestaurante}</ThemedText>
      <ThemedText type="smallBold">Entregar em</ThemedText>
      <ThemedText>{entrega.enderecoEntrega}</ThemedText>
      {entrega.complementoEntrega ? <ThemedText>{entrega.complementoEntrega}</ThemedText> : null}
      <Erro mensagem={erro} />
      <Botao titulo="Peguei o pedido, saí para entrega" carregando={ocupado} onPress={sair} />
    </Cartao>
  );
}

/** Etiqueta do status da entrega. */
function Selo({ texto, cor }: { texto: string; cor: string }) {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: cor + '22' }}>
      <ThemedText type="smallBold" style={{ color: cor, fontSize: 13, lineHeight: 18 }}>
        {texto}
      </ThemedText>
    </View>
  );
}
