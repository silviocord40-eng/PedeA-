import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, View } from 'react-native';

import { AcompanharPedido } from '@/components/acompanhar-pedido';
import { AtivarAvisos } from '@/components/ativar-avisos';
import { AvaliarPedido } from '@/components/avaliar-pedido';
import { Miniatura } from '@/components/campo-foto';
import { FalarComRestaurante } from '@/components/falar-com-restaurante';
import { FidelidadeDoPedido } from '@/components/fidelidade-do-pedido';
import { MapaEntregador } from '@/components/mapa-entregador';
import { linkDaPosicao } from '@/components/mapa-url';
import { ThemedText } from '@/components/themed-text';
import { Botao, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Pagamento, type Pedido, ROTULO_STATUS, STATUS_FINAIS, pagaNaEntrega } from '@/lib/api';
import { irPara } from '@/lib/ir-para';
import { formatarData, formatarDistancia, formatarPreco } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';
import { useAvisoDeStatus } from '@/lib/use-aviso-de-status';
import { useIntervalo } from '@/lib/use-intervalo';
import { useMeusPedidosAoVivo } from '@/lib/use-pedidos-ao-vivo';

export default function PedidoTela() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useExigirLogin('cliente');
  const tema = useTheme();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [pagamento, setPagamento] = useState<Pagamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      const p = await api<Pedido>(`/pedidos/${id}`, { token });
      setPedido(p);
      if (p.status === 'aguardando_pagamento') {
        setPagamento(await api<Pagamento>(`/pedidos/${id}/pagamento`, { token }));
      }
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [id, token]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  // Tempo real: cada mudança de status chega na hora. A conferência a cada 5 segundos continua para a
  // posição do entregador no mapa e para quando a conexão ao vivo cair.
  useMeusPedidosAoVivo(token, carregar);
  useIntervalo(carregar, 5000, !!pedido && !STATUS_FINAIS.includes(pedido.status));
  // Com a tela aberta no navegador, avisa a cada mudança (no app instalado, quem avisa é o push).
  useAvisoDeStatus(useMemo(() => (pedido ? [pedido] : null), [pedido]));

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

  if (!pedido) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }

  const aguardando = pedido.status === 'aguardando_pagamento';
  const encerrado = pedido.status === 'cancelado' || pedido.status === 'recusado';

  return (
    <Tela>
      <ThemedText type="subtitle">Pedido #{pedido.numero}</ThemedText>
      <ThemedText themeColor="textSecondary">
        {pedido.restaurante ? `${pedido.restaurante} · ` : ''}
        {formatarData(pedido.criadoEm)}
      </ThemedText>

      {STATUS_FINAIS.includes(pedido.status) ? null : (
        <AtivarAvisos texto="Quer ser avisado quando o pedido for aceito, ficar pronto e sair para entrega?" />
      )}

      {pedido.codigoEntrega && !aguardando && !encerrado && pedido.status !== 'entregue' ? (
        <View
          style={{
            borderWidth: 2,
            borderColor: tema.primary,
            borderRadius: 16,
            padding: Spacing.three,
            gap: Spacing.one,
            alignItems: 'center',
          }}>
          <ThemedText type="smallBold">Seu código de entrega</ThemedText>
          <ThemedText type="title" style={{ color: tema.primary, letterSpacing: 8 }}>
            {pedido.codigoEntrega}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
            Informe este código ao entregador quando receber o pedido. Sem ele, a entrega não é confirmada.
          </ThemedText>
        </View>
      ) : null}

      {!aguardando && !encerrado && !pagaNaEntrega(pedido.formaPagamento) ? (
        <Cartao>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            ✓ Pagamento confirmado
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Acompanhe abaixo cada etapa do seu pedido. Esta tela se atualiza sozinha.
          </ThemedText>
        </Cartao>
      ) : null}

      {aguardando && pagamento ? (
        <Cartao>
          <ThemedText type="smallBold">Falta pagar {formatarPreco(pagamento.valorCentavos)}</ThemedText>
          {pagamento.status === 'falhou' ? (
            <ThemedText type="small" style={{ color: tema.danger }} accessibilityLiveRegion="polite">
              O pagamento não foi aprovado e nada foi cobrado. Tente de novo, com Pix ou outro cartão.
            </ThemedText>
          ) : null}
          {pagamento.status === 'em_analise' ? (
            <ThemedText type="small" accessibilityLiveRegion="polite">
              O pagamento está em análise pela operadora do cartão. Não pague de novo: o pedido segue sozinho assim que
              for aprovado.
            </ThemedText>
          ) : null}
          {pagamento.pixCopiaECola ? (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                Copie o código Pix abaixo e pague no app do seu banco. O pedido vai para o restaurante assim que o
                pagamento cair.
              </ThemedText>
              <ThemedText selectable type="code">
                {pagamento.pixCopiaECola}
              </ThemedText>
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              Pague com Pix ou cartão na página segura de pagamento. O pedido vai para o restaurante assim que o
              pagamento for aprovado.
            </ThemedText>
          )}
          {pagamento.urlPagamento && !pagamento.simulado && pagamento.status !== 'em_analise' ? (
            <Botao
              titulo={pagamento.pixCopiaECola ? 'Ver QR Code do Pix' : 'Pagar com Pix ou cartão'}
              variante={pagamento.pixCopiaECola ? 'secundario' : 'primario'}
              onPress={() => irPara(pagamento.urlPagamento!)}
            />
          ) : null}
          {pagamento.simulado ? (
            <Botao
              titulo="Simular pagamento (teste)"
              carregando={ocupado}
              onPress={() =>
                acao(() =>
                  api(`/pagamentos/simulado/${pagamento.id}/confirmar`, {
                    metodo: 'POST',
                  }),
                )
              }
            />
          ) : null}
          <Botao
            titulo="Cancelar pedido"
            variante="secundario"
            desativado={ocupado}
            onPress={() =>
              acao(() =>
                api(`/pedidos/${pedido.id}/cancelar`, {
                  metodo: 'POST',
                  token,
                }),
              )
            }
          />
        </Cartao>
      ) : null}

      {encerrado ? (
        <Cartao>
          <ThemedText type="smallBold">{ROTULO_STATUS[pedido.status]}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {pedido.status === 'recusado'
              ? 'O restaurante não pôde aceitar o pedido. Se você já pagou, o valor volta para você automaticamente.'
              : 'Este pedido foi cancelado.'}
          </ThemedText>
        </Cartao>
      ) : !aguardando ? (
        <Cartao>
          <AcompanharPedido
            modo={pedido.modo}
            status={pedido.status}
            pagaNaEntrega={pagaNaEntrega(pedido.formaPagamento)}
          />
        </Cartao>
      ) : null}

      {pedido.status === 'em_rota' ? (
        <Cartao>
          <ThemedText type="smallBold">Onde está o entregador</ThemedText>
          {pedido.entregador?.localizacao ? (
            <>
              <MapaEntregador
                latitude={pedido.entregador.localizacao.latitude}
                longitude={pedido.entregador.localizacao.longitude}
              />
              <ThemedText type="small" themeColor="textSecondary">
                Atualizado {haQuanto(pedido.entregador.localizacao.em)}. O mapa se atualiza sozinho.
              </ThemedText>
              <Pressable
                accessibilityRole="link"
                onPress={() =>
                  Linking.openURL(
                    linkDaPosicao(pedido.entregador!.localizacao!.latitude, pedido.entregador!.localizacao!.longitude),
                  )
                }>
                <ThemedText type="linkPrimary">Abrir no Google Maps</ThemedText>
              </Pressable>
            </>
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              A posição do entregador aparece aqui assim que o celular dele enviar a localização.
            </ThemedText>
          )}
        </Cartao>
      ) : null}

      {pedido.entregador && !encerrado ? (
        <Cartao>
          <ThemedText type="smallBold">Seu entregador</ThemedText>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <Miniatura url={pedido.entregador.fotoUrl} rotulo={pedido.entregador.nome} tamanho={64} redonda />
            <View style={{ flex: 1, gap: Spacing.half }}>
              <ThemedText>{pedido.entregador.nome}</ThemedText>
              {pedido.entregador.marcaMoto || pedido.entregador.modeloMoto ? (
                <ThemedText type="small" themeColor="textSecondary">
                  Moto {[pedido.entregador.marcaMoto, pedido.entregador.modeloMoto].filter(Boolean).join(' ')}
                </ThemedText>
              ) : null}
            </View>
          </View>
        </Cartao>
      ) : null}

      <FidelidadeDoPedido pedido={pedido} />

      <Cartao>
        {pedido.itens.map((i, n) => (
          <View key={n} style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <ThemedText>
                {i.quantidade}× {i.nome}
                {i.brinde ? ' (brinde de fidelidade)' : ''}
              </ThemedText>
              {i.adicionais ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {i.adicionais}
                </ThemedText>
              ) : null}
            </View>
            <ThemedText>{formatarPreco(i.precoUnitarioCentavos * i.quantidade)}</ThemedText>
          </View>
        ))}
        {pedido.taxaEntregaCentavos ? (
          <ThemedText type="small" themeColor="textSecondary">
            Entrega{pedido.distanciaEntregaMetros ? ` (${formatarDistancia(pedido.distanciaEntregaMetros)})` : ''}{' '}
            {formatarPreco(pedido.taxaEntregaCentavos)}
          </ThemedText>
        ) : null}
        <ThemedText type="smallBold">Total {formatarPreco(pedido.totalCentavos)}</ThemedText>
        {pagaNaEntrega(pedido.formaPagamento) ? (
          <ThemedText type="small">
            {pedido.formaPagamento === 'dinheiro'
              ? `Pagamento em dinheiro ${pedido.modo === 'retirada' ? 'na retirada' : 'na entrega'}${
                  pedido.trocoParaCentavos ? ` · troco para ${formatarPreco(pedido.trocoParaCentavos)}` : ''
                }`
              : `Pagamento ${
                  { pix_entrega: 'por Pix', credito_entrega: 'no cartão de crédito', debito: 'no cartão de débito' }[
                    pedido.formaPagamento as 'pix_entrega' | 'credito_entrega' | 'debito'
                  ]
                } ${pedido.modo === 'retirada' ? 'na retirada' : 'na entrega'}`}
          </ThemedText>
        ) : null}
        {pedido.enderecoEntrega ? (
          <ThemedText type="small" themeColor="textSecondary">
            Entregar em: {pedido.enderecoEntrega}
          </ThemedText>
        ) : null}
      </Cartao>
      {pedido.nota ? (
        <Cartao>
          <Botao
            titulo="Ver nota fiscal"
            variante="secundario"
            onPress={() => void Linking.openURL(pedido.nota!.url)}
          />
          {pedido.nota.teste ? (
            <ThemedText type="small" themeColor="textSecondary">
              Nota de teste, sem valor fiscal.
            </ThemedText>
          ) : null}
        </Cartao>
      ) : null}
      {pedido.restaurante ? (
        <FalarComRestaurante
          nome={pedido.restaurante}
          whatsapp={pedido.whatsappRestaurante}
          mensagem={`Olá, ${pedido.restaurante}! Sobre o meu pedido #${pedido.numero} pelo PedeAí:`}
        />
      ) : null}
      {/* A avaliação fica no fim da tela, depois dos itens e do pagamento. */}
      <AvaliarPedido pedido={pedido} token={token} aoAvaliar={setPedido} />
      <Erro mensagem={erro} />
    </Tela>
  );
}

function haQuanto(iso: string) {
  const segundos = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (segundos < 60) return 'agora há pouco';
  const minutos = Math.round(segundos / 60);
  return `há ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}`;
}
