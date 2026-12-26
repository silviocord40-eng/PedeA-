import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CampoEndereco, type EnderecoEscolhido } from '@/components/campo-endereco';
import { EntrarPeloCelular } from '@/components/entrar-pelo-celular';
import { Quantidade } from '@/components/quantidade';
import {
  api,
  type CardapioPublico,
  ErroApi,
  faixaDeTempo,
  type FormaPagamento,
  type Loja,
  type Pagamento,
  pagaNaEntrega,
  type Pedido,
  textoTaxaEntrega,
} from '@/lib/api';
import { useCarrinho } from '@/lib/carrinho';
import { descontoDosBrindes, useFidelidade } from '@/lib/fidelidade';
import { formatarDistancia, formatarPreco, lerPreco, mascaraCelular, mascaraCpf } from '@/lib/formatar';
import { irPara } from '@/lib/ir-para';
import { useSessao } from '@/lib/sessao';

export default function CarrinhoTela() {
  const carrinho = useCarrinho();
  const { token, usuario, sair } = useSessao();
  const tema = useTheme();
  const [loja, setLoja] = useState<Loja | null>(null);
  const [precoBase, setPrecoBase] = useState<Record<string, number>>({});
  const fidelidade = useFidelidade(carrinho.restauranteId);
  // Para cada produto com brinde, o cliente responde se usa agora ou guarda para depois.
  const [usoBrinde, setUsoBrinde] = useState<Record<string, 'usar' | 'guardar'>>({});
  const [tipo, setTipo] = useState<'entrega' | 'retirada'>('entrega');
  const [nome, setNome] = useState('');
  const [endereco, setEndereco] = useState<EnderecoEscolhido>({ endereco: '', latitude: null, longitude: null });
  const [complemento, setComplemento] = useState('');
  // Na entrega o cliente sempre responde se está em casa. Em casa: o endereço do cadastro. Fora de casa: onde ele está
  // agora, que vale só para este pedido e não troca o endereço salvo.
  const [emCasa, setEmCasa] = useState<'sim' | 'nao' | null>(null);
  const [enderecoFora, setEnderecoFora] = useState<EnderecoEscolhido>({ endereco: '', latitude: null, longitude: null });
  const [complementoFora, setComplementoFora] = useState('');
  const [forma, setForma] = useState<FormaPagamento>('pix_entrega');
  const [troco, setTroco] = useState('');
  /** Loja que emite nota: CPF do cliente. */
  const [cpf, setCpf] = useState('');
  const [observacao, setObservacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // "Não é você?": sai da conta e abre o cadastro de cliente novo, sem levar nada do cliente anterior.
  const [novoCliente, setNovoCliente] = useState(false);
  async function naoSouEu() {
    setNome('');
    setEndereco({ endereco: '', latitude: null, longitude: null });
    setComplemento('');
    setEmCasa(null);
    setCpf('');
    setNovoCliente(true);
    await sair();
  }

  useEffect(() => {
    if (!carrinho.restauranteId) return;
    api<CardapioPublico>(`/lojas/${carrinho.restauranteId}/cardapio`)
      .then((d) => {
        setLoja(d.restaurante);
        setPrecoBase(
          Object.fromEntries(
            [...d.categorias.flatMap((c) => c.itens), ...d.semCategoria].map((i) => [i.id, i.precoCentavos]),
          ),
        );
        // Se a loja só faz uma das duas, já deixa escolhida.
        if (!d.restaurante.aceitaDelivery && d.restaurante.aceitaRetirada) setTipo('retirada');
        // Pagar pelo app vem primeiro: se a loja recebe pelo app, já começa com Pix pelo app.
        if (d.restaurante.pagamentoOnline !== false) setForma('pix');
      })
      .catch(() => {});
  }, [carrinho.restauranteId]);

  // Ao entrar com o celular, o cadastro do cliente preenche nome e endereço.
  // Entrou só com o celular e já tinha endereço: mostra o salvo (mascarado) e o pedido usa o completo, no servidor.
  const enderecoSalvo = usuario?.mascarado && usuario.endereco ? usuario.endereco : null;
  const foraDeCasa = emCasa === 'nao';
  const usarSalvo = !!enderecoSalvo && emCasa === 'sim';
  // O endereço deste pedido: o de casa ou o de onde o cliente está agora.
  const enderecoPedido = foraDeCasa ? enderecoFora : endereco;
  const complementoPedido = foraDeCasa ? complementoFora : complemento;

  useEffect(() => {
    if (!usuario || usuario.mascarado) return;
    setNome((n) => n || usuario.nome);
    if (usuario.endereco) {
      setEndereco((e) =>
        e.endereco
          ? e
          : { endereco: usuario.endereco!, latitude: usuario.latitude ?? null, longitude: usuario.longitude ?? null },
      );
      setComplemento((c) => c || usuario.complemento || '');
    }
  }, [usuario]);

  // O cadastro se salva sozinho: no primeiro acesso, nome, celular e endereço já ficam guardados para o próximo pedido.
  const [salvo, setSalvo] = useState(false);
  const ultimoSalvo = useRef<string | null>(null);
  useEffect(() => {
    // Dados mascarados não se trocam por aqui (o servidor também não deixa).
    if (!token || !usuario || usuario.mascarado) return;
    const mudancas: Record<string, unknown> = {};
    if (nome.trim().length >= 3 && nome.trim() !== usuario.nome) mudancas.nome = nome.trim();
    if (endereco.endereco.trim().length >= 5 && endereco.endereco.trim() !== (usuario.endereco ?? '')) {
      mudancas.endereco = endereco.endereco.trim();
      if (endereco.latitude != null)
        Object.assign(mudancas, { latitude: endereco.latitude, longitude: endereco.longitude });
    }
    if ((endereco.endereco.trim() || usuario.endereco) && complemento.trim() !== (usuario.complemento ?? '')) {
      mudancas.complemento = complemento.trim() || null;
    }
    const chave = JSON.stringify(mudancas);
    if (chave === '{}' || chave === ultimoSalvo.current) return;
    setSalvo(false);
    const espera = setTimeout(() => {
      api('/auth/eu', { metodo: 'PATCH', token, corpo: mudancas })
        .then(() => {
          ultimoSalvo.current = chave;
          setSalvo(true);
        })
        .catch(() => {});
    }, 900);
    return () => clearTimeout(espera);
  }, [token, usuario, nome, endereco, complemento]);

  // Loja que cobra por distância (ou tem raio de entrega): a taxa sai do ponto escolhido no mapa.
  const porDistancia = !!loja?.taxaPorDistancia;
  const medeDistancia = porDistancia || !!loja?.raioEntregaMetros;
  const [cotacao, setCotacao] = useState<
    { taxaEntregaCentavos: number; distanciaMetros: number | null } | { erro: string } | null
  >(null);
  const { latitude, longitude } = enderecoPedido;
  const textoEndereco = enderecoPedido.endereco.trim();
  // Confere o endereço assim que o cliente o informa (escolhido no mapa, digitado ou o salvo no cadastro), para
  // avisar antes do pagamento se ele fica fora da área que o restaurante atende.
  useEffect(() => {
    setCotacao(null);
    if (!medeDistancia || tipo === 'retirada' || emCasa === null) return;
    const temPonto = latitude != null && longitude != null;
    const ponto = temPonto ? { latitude, longitude } : {};
    let chamada: (() => Promise<{ taxaEntregaCentavos: number; distanciaMetros: number | null }>) | null = null;
    if (token && (usarSalvo || temPonto || textoEndereco.length >= 5)) {
      chamada = () =>
        api('/pedidos/cotar-entrega', {
          metodo: 'POST',
          token,
          corpo: {
            restauranteId: carrinho.restauranteId,
            ...(usarSalvo ? { usarEnderecoSalvo: true } : { endereco: textoEndereco || undefined, ...ponto }),
          },
        });
    } else if (!usarSalvo && temPonto) {
      const q = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
      chamada = () => api(`/lojas/${carrinho.restauranteId}/taxa-entrega?${q}`);
    }
    if (!chamada) return;
    let cancelado = false;
    // Endereço só digitado: espera o cliente parar de escrever antes de procurar no mapa.
    const espera = setTimeout(
      () =>
        chamada()
          .then((c) => !cancelado && setCotacao(c))
          .catch((e) => {
            if (cancelado) return;
            // 409: fora da área. Outros erros (endereço não encontrado, sem internet) o pedido mostra ao fechar.
            if (e instanceof ErroApi && e.status === 409) setCotacao({ erro: e.message });
          }),
      usarSalvo || temPonto ? 0 : 900,
    );
    return () => {
      cancelado = true;
      clearTimeout(espera);
    };
  }, [medeDistancia, tipo, emCasa, usarSalvo, latitude, longitude, textoEndereco, token, carrinho.restauranteId]);

  // Na retirada não há dinheiro: se estava escolhido, troca para Pix na retirada.
  useEffect(() => {
    if (tipo === 'retirada' && forma === 'dinheiro') setForma('pix_entrega');
  }, [tipo, forma]);

  if (carrinho.linhas.length === 0) {
    return (
      <Tela>
        <ThemedText type="subtitle">Carrinho vazio</ThemedText>
        <Botao titulo="Voltar ao cardápio" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </Tela>
    );
  }

  const retirada = tipo === 'retirada';
  const cotada = cotacao && 'taxaEntregaCentavos' in cotacao ? cotacao : null;
  const foraDaArea = !retirada && cotacao && 'erro' in cotacao ? cotacao.erro : null;
  const taxaCalculada = retirada ? 0 : (cotada?.taxaEntregaCentavos ?? loja?.taxaEntregaCentavos ?? 0);
  // Por distância, sem o ponto no mapa a taxa ainda não é conhecida (com o endereço salvo, sai ao confirmar).
  const taxaSemPonto = !retirada && porDistancia && !cotada;
  // Brindes do programa de fidelidade que cabem neste pedido; só valem os que o cliente escolheu usar.
  const brindesPossiveis = descontoDosBrindes(carrinho.linhas, fidelidade, precoBase).itens;
  const brindesSemResposta = brindesPossiveis.filter((b) => !usoBrinde[b.itemId]);
  const usarBrindes = brindesPossiveis.filter((b) => usoBrinde[b.itemId] === 'usar').map((b) => b.itemId);
  const brindes = descontoDosBrindes(
    carrinho.linhas,
    Object.fromEntries(Object.entries(fidelidade).filter(([id]) => usarBrindes.includes(id))),
    precoBase,
  );
  // Entrega grátis a partir do valor mínimo da loja (conta o valor dos produtos, já com os brindes).
  const produtosCentavos = carrinho.subtotalCentavos - brindes.centavos;
  const minimoGratis = loja?.entregaGratisAcimaCentavos ?? null;
  const ganhouGratis = !retirada && minimoGratis !== null && produtosCentavos >= minimoGratis;
  const faltaGratis = !retirada && minimoGratis !== null && !ganhouGratis ? minimoGratis - produtosCentavos : null;
  const taxa = ganhouGratis ? 0 : taxaCalculada;
  const taxaPendente = taxaSemPonto && !ganhouGratis;
  const total = produtosCentavos + taxa;
  const trocoCentavos = troco.trim() ? lerPreco(troco) : null;
  const trocoInvalido = forma === 'dinheiro' && !!troco.trim() && (trocoCentavos === null || trocoCentavos < total);
  const nomeOk = !!usuario?.mascarado || nome.trim().length >= 3;
  // Pix e cartão pelo app só aparecem se a loja recebe pelo app (o dinheiro vai direto para a conta dela).
  const aceitaOnline = loja?.pagamentoOnline !== false;
  const aceitaNaEntrega = loja?.pagamentoNaEntrega !== false;
  // O dono ainda não marcou nenhuma forma de pagamento: não dá para fechar o pedido.
  const semPagamento = !aceitaOnline && !aceitaNaEntrega;
  const faltaEmCasa = !retirada && !!token && !!usuario && emCasa === null;
  const enderecoOk = retirada || (emCasa !== null && (usarSalvo || enderecoPedido.endereco.trim().length >= 5));

  // Loja que emite nota fiscal: na entrega o CPF é obrigatório; na retirada, só se o cliente quiser.
  const cpfDigitos = cpf.replace(/\D/g, '').length;
  const cpfSalvo = !!usuario?.temCpf && !usuario.mascarado;
  const cpfOk = !loja?.emiteNota || cpfDigitos === 11 || (cpfDigitos === 0 && (retirada || cpfSalvo));

  /** Volta ao cardápio do restaurante, sem perder o que já está no carrinho. */
  function continuar() {
    if (router.canGoBack()) router.back();
    else if (loja?.slug) router.replace({ pathname: '/r/[slug]', params: { slug: loja.slug } });
    else router.replace('/');
  }

  async function finalizar() {
    if (!token) return;
    setErro(null);
    setEnviando(true);
    try {
      const pedido = await api<Pedido & { pagamento: Pagamento | null }>('/pedidos', {
        metodo: 'POST',
        token,
        corpo: {
          restauranteId: carrinho.restauranteId,
          tipo,
          ...(usuario?.mascarado ? {} : { nome: nome.trim() }),
          ...(retirada
            ? {}
            : usarSalvo
              ? { usarEnderecoSalvo: true }
              : {
                  ...(foraDeCasa ? { foraDeCasa: true } : {}),
                  endereco: enderecoPedido.endereco.trim(),
                  complemento: complementoPedido.trim() || undefined,
                  ...(enderecoPedido.latitude != null
                    ? { latitude: enderecoPedido.latitude, longitude: enderecoPedido.longitude }
                    : {}),
                }),
          formaPagamento: forma,
          trocoParaCentavos: forma === 'dinheiro' ? trocoCentavos : undefined,
          observacao: observacao || undefined,
          ...(loja?.emiteNota && cpf ? { cpf } : {}),
          itens: carrinho.linhas.map((l) => ({ itemId: l.itemId, quantidade: l.quantidade, adicionais: l.adicionais })),
          usarBrindes,
        },
      });
      carrinho.limpar();
      const pagina = pedido.pagamento?.simulado ? null : pedido.pagamento?.urlPagamento;
      if (!pagina || Platform.OS !== 'web') router.replace({ pathname: '/pedido/[id]', params: { id: pedido.id } });
      // Vai direto para a página de pagamento; ao voltar, cai na tela do pedido.
      if (pagina) irPara(pagina, `/pedido/${pedido.id}`);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Seu pedido</ThemedText>
      {loja ? <ThemedText themeColor="textSecondary">{loja.nome}</ThemedText> : null}
      <Cartao>
        {carrinho.linhas.map((l) => (
          <View key={l.chave} style={estilos.linha}>
            <View style={{ flex: 1 }}>
              <ThemedText>{l.nome}</ThemedText>
              {l.adicionaisTexto ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {l.adicionaisTexto}
                </ThemedText>
              ) : null}
              <Quantidade
                nome={l.nome}
                quantidade={l.quantidade}
                aoMudar={(q) => carrinho.mudarQuantidade(l.chave, q)}
              />
            </View>
            <ThemedText>{formatarPreco(l.precoUnitarioCentavos * l.quantidade)}</ThemedText>
          </View>
        ))}
        {brindes.centavos > 0 ? (
          <View style={estilos.linha}>
            <ThemedText type="small" style={{ flex: 1, color: tema.success }}>
              Brinde de fidelidade: {brindes.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')} grátis
            </ThemedText>
            <ThemedText type="small" style={{ color: tema.success }}>
              − {formatarPreco(brindes.centavos)}
            </ThemedText>
          </View>
        ) : null}
        <View style={estilos.linha}>
          <ThemedText type="small" style={{ flex: 1 }}>
            Subtotal
          </ThemedText>
          <ThemedText type="small">{formatarPreco(produtosCentavos)}</ThemedText>
        </View>
        <View style={estilos.linha}>
          <ThemedText type="small" style={{ flex: 1 }}>
            {retirada
              ? 'Retirada na loja'
              : cotada?.distanciaMetros
                ? `Taxa de entrega (${formatarDistancia(cotada.distanciaMetros)})`
                : 'Taxa de entrega'}
          </ThemedText>
          <ThemedText type="small" style={ganhouGratis ? { color: tema.success } : undefined}>
            {retirada
              ? 'Sem taxa'
              : ganhouGratis
                ? taxaCalculada && !taxaSemPonto
                  ? `Grátis (era ${formatarPreco(taxaCalculada)})`
                  : 'Grátis'
                : taxaPendente
                ? usarSalvo
                  ? 'Pela distância'
                  : emCasa === null
                    ? 'Diga onde entregar'
                    : 'Escolha o endereço'
                : taxa
                  ? formatarPreco(taxa)
                  : 'Grátis'}
          </ThemedText>
        </View>
        <View style={estilos.linha}>
          <ThemedText type="smallBold" style={{ flex: 1 }}>
            Total
          </ThemedText>
          <ThemedText type="smallBold">
            {taxaPendente ? `${formatarPreco(total)} + entrega` : formatarPreco(total)}
          </ThemedText>
        </View>
        {ganhouGratis ? (
          <ThemedText type="small" style={{ color: tema.success }}>
            🎉 Você ganhou entrega grátis (pedidos a partir de {formatarPreco(minimoGratis!)}).
          </ThemedText>
        ) : faltaGratis !== null ? (
          <ThemedText type="small" themeColor="textSecondary">
            Faltam {formatarPreco(faltaGratis)} para ganhar entrega grátis.
          </ThemedText>
        ) : null}
      </Cartao>

      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Como você quer receber?</ThemedText>
        <Pilulas
          opcoes={[
            ...(loja?.aceitaDelivery !== false ? [{ valor: 'entrega' as const, rotulo: 'Entrega' }] : []),
            ...(loja?.aceitaRetirada ? [{ valor: 'retirada' as const, rotulo: 'Retirar na loja' }] : []),
          ]}
          valor={tipo}
          aoEscolher={setTipo}
        />
        {loja ? (
          <ThemedText type="small" themeColor="textSecondary">
            {retirada
              ? `Fica pronto em ${faixaDeTempo(loja.tempoRetirada)}. Retire em: ${loja.endereco}`
              : `Chega em ${faixaDeTempo(loja.tempoEntrega)} · taxa de entrega ${textoTaxaEntrega(loja)}${
                  loja.raioEntregaMetros ? ` · entrega até ${formatarDistancia(loja.raioEntregaMetros)}` : ''
                }`}
          </ThemedText>
        ) : null}
      </View>
      {brindesPossiveis.map((b) => (
        <PerguntaBrinde
          key={b.itemId}
          nome={b.nome}
          quantidade={b.quantidade}
          valorCentavos={b.quantidade * (precoBase[b.itemId] ?? 0)}
          escolha={usoBrinde[b.itemId] ?? null}
          aoEscolher={(v) => setUsoBrinde((u) => ({ ...u, [b.itemId]: v }))}
        />
      ))}
      <View style={{ gap: Spacing.one }}>
        <ThemedText type="smallBold">Pagamento</ThemedText>
        {semPagamento ? (
          <ThemedText type="small" style={{ color: tema.danger }}>
            Este restaurante ainda não escolheu como receber o pagamento, e por isso não dá para fechar o pedido agora. Fale
            com ele pelo WhatsApp ou tente mais tarde.
          </ThemedText>
        ) : null}
        {aceitaOnline ? (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              Pagar agora pelo app
            </ThemedText>
            <Pilulas
              opcoes={
                // No Mercado Pago, o cliente escolhe entre Pix e cartão na página de pagamento.
                loja?.formaNaPagina
                  ? [{ valor: 'pix' as const, rotulo: 'Pix ou cartão' }]
                  : [
                      { valor: 'pix' as const, rotulo: 'Pix' },
                      { valor: 'cartao' as const, rotulo: 'Cartão de crédito' },
                    ]
              }
              valor={pagaNaEntrega(forma) ? null : forma}
              aoEscolher={setForma}
            />
          </>
        ) : null}
        {aceitaNaEntrega ? (
          <>
            <ThemedText
              type="small"
              themeColor="textSecondary"
              style={aceitaOnline ? { marginTop: Spacing.one } : undefined}>
              {`${aceitaOnline ? 'Ou pagar' : 'Pagar'} ${retirada ? 'na retirada' : 'na entrega'}`}
            </ThemedText>
            <Pilulas
              opcoes={[
                { valor: 'pix_entrega', rotulo: 'Pix' },
                { valor: 'credito_entrega', rotulo: 'Cartão de crédito' },
                { valor: 'debito', rotulo: 'Cartão de débito' },
                // Na retirada o pagamento é só por Pix ou cartão.
                ...(retirada ? [] : [{ valor: 'dinheiro' as const, rotulo: 'Dinheiro' }]),
              ]}
              valor={pagaNaEntrega(forma) ? forma : null}
              aoEscolher={setForma}
            />
          </>
        ) : null}
      </View>
      {forma === 'dinheiro' ? (
        <Campo
          rotulo="Troco para quanto? (opcional)"
          placeholder="Ex.: 100,00"
          keyboardType="decimal-pad"
          value={troco}
          onChangeText={setTroco}
          dica={
            trocoInvalido
              ? `O troco precisa ser para um valor maior que ${formatarPreco(total)}.`
              : 'Deixe vazio se vai pagar o valor certo.'
          }
        />
      ) : null}
      <Cartao>
        <ThemedText type="smallBold">Seus dados</ThemedText>
        {!token || !usuario ? (
          <EntrarPeloCelular novoCliente={novoCliente} pedeEndereco={!retirada} />
        ) : (
          <>
            {usuario.mascarado ? (
              <ThemedText>Olá, {usuario.nome}! Que bom ter você de volta.</ThemedText>
            ) : (
              <Campo
                rotulo="Nome completo"
                placeholder="Ex.: Maria da Silva"
                autoComplete="name"
                autoCapitalize="words"
                value={nome}
                onChangeText={setNome}
                dica={nome.trim() && !nomeOk ? 'Informe seu nome completo.' : undefined}
              />
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
              <ThemedText type="small" style={{ flex: 1 }}>
                Celular: {mascaraCelular(usuario.telefone.replace('+55', ''))}
              </ThemedText>
              <Pressable accessibilityRole="button" onPress={naoSouEu}>
                <ThemedText type="small" style={{ color: tema.primary }}>
                  Não é você?
                </ThemedText>
              </Pressable>
            </View>
            {retirada ? null : (
              <View style={{ gap: Spacing.one }}>
                <ThemedText type="smallBold" style={{ color: tema.danger }}>
                  Você está em casa agora?
                </ThemedText>
                <Pilulas
                  opcoes={[
                    { valor: 'sim' as const, rotulo: 'Sim, estou em casa' },
                    { valor: 'nao' as const, rotulo: 'Não, estou em outro lugar' },
                  ]}
                  valor={emCasa}
                  aoEscolher={setEmCasa}
                />
              </View>
            )}
            {retirada || emCasa === null ? null : foraDeCasa ? (
              <>
                <CampoEndereco
                  rotulo="Onde você está agora?"
                  valor={enderecoFora}
                  aoMudar={setEnderecoFora}
                  token={token}
                  cidade={loja?.cidade}
                  uf={loja?.uf}
                />
                {foraDaArea ? <Erro mensagem={foraDaArea} /> : null}
                <Campo
                  rotulo="Complemento (opcional)"
                  placeholder="Empresa, sala, ponto de referência"
                  value={complementoFora}
                  onChangeText={setComplementoFora}
                />
                <ThemedText type="small" themeColor="textSecondary">
                  Este endereço vale só para este pedido. O endereço da sua casa continua salvo.
                </ThemedText>
              </>
            ) : usarSalvo ? (
              <View style={{ gap: Spacing.one }}>
                <ThemedText type="smallBold">Entregar em casa</ThemedText>
                <ThemedText>
                  {enderecoSalvo}
                  {usuario.complemento ? ' (com o complemento salvo)' : ''}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Por segurança, parte do endereço fica escondida. O restaurante recebe o endereço completo.
                </ThemedText>
                {foraDaArea ? <Erro mensagem={foraDaArea} /> : null}
              </View>
            ) : (
              <>
                <CampoEndereco
                  rotulo="Endereço da sua casa"
                  valor={endereco}
                  aoMudar={setEndereco}
                  token={token}
                  cidade={loja?.cidade}
                  uf={loja?.uf}
                />
                {foraDaArea ? <Erro mensagem={foraDaArea} /> : null}
                <Campo
                  rotulo="Complemento (opcional)"
                  placeholder="Apto, bloco, ponto de referência"
                  value={complemento}
                  onChangeText={setComplemento}
                />
              </>
            )}
            {loja?.emiteNota ? (
              <Campo
                rotulo={retirada || cpfSalvo ? 'CPF na nota (opcional)' : 'CPF para a nota fiscal'}
                placeholder="000.000.000-00"
                keyboardType="number-pad"
                value={cpf}
                onChangeText={(v) => setCpf(mascaraCpf(v))}
                dica={
                  cpfSalvo
                    ? 'Vazio, usamos o CPF já salvo no seu cadastro.'
                    : retirada
                      ? undefined
                      : 'Este restaurante emite nota fiscal, e na entrega ela precisa do CPF.'
                }
              />
            ) : null}
            {salvo ? (
              <ThemedText type="small" style={{ color: tema.success }}>
                ✓ Seus dados ficaram salvos para o próximo pedido.
              </ThemedText>
            ) : null}
          </>
        )}
      </Cartao>
      <Campo
        rotulo="Observação (opcional)"
        placeholder="Ex.: sem cebola"
        value={observacao}
        onChangeText={setObservacao}
      />


      {faltaEmCasa ? (
        <ThemedText type="small" style={{ color: tema.danger }}>
          Responda se você está em casa para fechar o pedido.
        </ThemedText>
      ) : null}
      {brindesSemResposta.length ? (
        <ThemedText type="small" style={{ color: tema.danger }}>
          Responda se quer usar seu brinde de {brindesSemResposta.map((b) => b.nome).join(', ')} para fechar o pedido.
        </ThemedText>
      ) : null}
      {foraDaArea ? (
        <Cartao>
          <ThemedText type="smallBold" style={{ color: tema.danger }}>
            Este endereço fica fora da área de entrega
          </ThemedText>
          <ThemedText type="small">
            {foraDaArea} Troque o endereço para fechar o pedido; nada foi cobrado.
          </ThemedText>
          {loja?.aceitaRetirada ? (
            <Pressable accessibilityRole="button" onPress={() => setTipo('retirada')}>
              <ThemedText type="small" style={{ color: tema.primary }}>
                Prefere retirar na loja? Toque aqui.
              </ThemedText>
            </Pressable>
          ) : null}
        </Cartao>
      ) : null}
      <Erro mensagem={erro} />
      <Botao
        titulo={token ? `Fechar pedido · ${formatarPreco(total)}` : 'Informe seu celular para fechar o pedido'}
        onPress={finalizar}
        carregando={enviando}
        desativado={!token || !nomeOk || !enderecoOk || !cpfOk || trocoInvalido || !!foraDaArea || brindesSemResposta.length > 0 || semPagamento}
      />
      <Botao titulo="Continuar escolhendo" variante="secundario" onPress={continuar} />
    </Tela>
  );
}

/** Programa de fidelidade: o cliente tem brinde neste produto e escolhe se usa agora ou guarda. */
function PerguntaBrinde({
  nome,
  quantidade,
  valorCentavos,
  escolha,
  aoEscolher,
}: {
  nome: string;
  quantidade: number;
  valorCentavos: number;
  escolha: 'usar' | 'guardar' | null;
  aoEscolher: (v: 'usar' | 'guardar') => void;
}) {
  const tema = useTheme();
  return (
    <View
      style={{
        borderWidth: 2,
        borderColor: tema.success,
        backgroundColor: tema.success + '14',
        borderRadius: 16,
        padding: Spacing.three,
        gap: Spacing.two,
      }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
        <Ionicons name="gift" size={28} color={tema.success} />
        <View style={{ flex: 1 }}>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            Você tem {quantidade === 1 ? 'um brinde' : `${quantidade} brindes`} de fidelidade!
          </ThemedText>
          <ThemedText type="small">
            {quantidade}× {nome} grátis neste pedido (economia de {formatarPreco(valorCentavos)}). Quer usar agora?
          </ThemedText>
        </View>
      </View>
      <Pilulas
        opcoes={[
          { valor: 'usar' as const, rotulo: 'Sim, usar agora' },
          { valor: 'guardar' as const, rotulo: 'Não, guardar para depois' },
        ]}
        valor={escolha}
        aoEscolher={aoEscolher}
      />
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
});
