import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { CampoEndereco, type EnderecoEscolhido } from '@/components/campo-endereco';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ErroApi, type MeuRestaurante } from '@/lib/api';
import { formatarDistancia, formatarPreco, kmParaCampo, lerKm, lerPreco, precoParaCampo } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useMeuRestaurante } from '@/lib/use-meu-restaurante';

/** Ícone "Taxa de entrega" do painel. */
export default function TaxaEntregaTela() {
  const { restaurante, aoMudar, erro } = useMeuRestaurante();
  if (!restaurante) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }
  return (
    <Tela>
      <ThemedText type="subtitle">Taxa de entrega</ThemedText>
      <ThemedText themeColor="textSecondary">
        Quanto o cliente paga pela entrega: um valor fixo, pela distância ou nada (entrega grátis).
      </ThemedText>
      <TaxaEntrega restaurante={restaurante} aoMudar={aoMudar} />
    </Tela>
  );
}

type Props = { restaurante: MeuRestaurante; aoMudar: (r: Partial<MeuRestaurante>) => void };

type Modo = 'fixa' | 'distancia' | 'gratis';

/**
 * Taxa de entrega: grátis, fixa, ou pela distância da loja até o cliente (taxa base até alguns km, mais um valor por km).
 * Para cobrar por distância, a loja marca o seu endereço no mapa.
 */
function TaxaEntrega({ restaurante, aoMudar }: Props) {
  const { token } = useSessao();
  // Entrega grátis = taxa fixa de R$ 0,00 (o cliente vê a taxa como "grátis").
  const [modo, setModo] = useState<Modo>(
    restaurante.taxaPorKmCentavos !== null ? 'distancia' : restaurante.taxaEntregaCentavos === 0 ? 'gratis' : 'fixa',
  );
  const [base, setBase] = useState(precoParaCampo(restaurante.taxaEntregaCentavos));
  const [porKm, setPorKm] = useState(
    restaurante.taxaPorKmCentavos !== null ? precoParaCampo(restaurante.taxaPorKmCentavos) : '',
  );
  const [inclusa, setInclusa] = useState(kmParaCampo(restaurante.distanciaInclusaMetros));
  const [raio, setRaio] = useState(restaurante.raioEntregaMetros ? kmParaCampo(restaurante.raioEntregaMetros) : '');
  const [local, setLocal] = useState<EnderecoEscolhido>({
    endereco: restaurante.latitude !== null ? restaurante.enderecoTexto : '',
    latitude: restaurante.latitude,
    longitude: restaurante.longitude,
  });
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [salvo, setSalvo] = useState(false);
  const [gratis, setGratis] = useState(
    restaurante.entregaGratisAcimaCentavos ? precoParaCampo(restaurante.entregaGratisAcimaCentavos) : '',
  );
  const gratisCentavos = gratis.trim() ? lerPreco(gratis) : null;
  const gratisOk = !gratis.trim() || (gratisCentavos !== null && gratisCentavos > 0);

  const baseCentavos = lerPreco(base);
  const porKmCentavos = lerPreco(porKm);
  const inclusaMetros = inclusa.trim() ? lerKm(inclusa) : 0;
  const raioMetros = raio.trim() ? lerKm(raio) : null;
  const temLocal = local.latitude != null && local.longitude != null;
  const valido =
    modo === 'gratis' ||
    (baseCentavos !== null &&
      gratisOk &&
      (modo === 'fixa' ||
        (porKmCentavos !== null &&
          inclusaMetros !== null &&
          temLocal &&
          (!raio.trim() || (raioMetros !== null && raioMetros >= 100)))));

  // Exemplo para o dono conferir a regra: 2 km além da distância incluída.
  const exemploMetros = (inclusaMetros ?? 0) + 2000;
  const exemplo =
    modo === 'distancia' && baseCentavos !== null && porKmCentavos !== null
      ? `Ex.: um cliente a ${formatarDistancia(exemploMetros)} paga ${formatarPreco(baseCentavos + 2 * porKmCentavos)}.`
      : null;

  async function salvar() {
    if (!valido) return;
    setErro(null);
    setSalvo(false);
    setOcupado(true);
    try {
      const dados =
        modo === 'gratis'
          ? {
              taxaEntregaCentavos: 0,
              taxaPorKmCentavos: null,
              raioEntregaMetros: null,
              entregaGratisAcimaCentavos: null,
            }
          : modo === 'fixa'
            ? {
                taxaEntregaCentavos: baseCentavos,
                taxaPorKmCentavos: null,
                raioEntregaMetros: null,
                entregaGratisAcimaCentavos: gratisCentavos,
              }
            : {
                entregaGratisAcimaCentavos: gratisCentavos,
                taxaEntregaCentavos: baseCentavos,
                taxaPorKmCentavos: porKmCentavos,
                distanciaInclusaMetros: inclusaMetros,
                raioEntregaMetros: raioMetros,
                local: { latitude: local.latitude, longitude: local.longitude },
              };
      aoMudar(await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo: dados }));
      setSalvo(true);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <Pilulas
        opcoes={[
          { valor: 'fixa', rotulo: 'Taxa fixa' },
          { valor: 'distancia', rotulo: 'Pela distância' },
          { valor: 'gratis', rotulo: 'Entrega grátis' },
        ]}
        valor={modo}
        aoEscolher={(m) => {
          setModo(m);
          setSalvo(false);
        }}
      />
      {modo === 'gratis' ? (
        <ThemedText type="small" themeColor="textSecondary">
          A loja não cobra taxa de entrega: todo pedido de delivery sai com entrega grátis, e o cliente vê a taxa como
          grátis no cardápio e no carrinho.
        </ThemedText>
      ) : modo === 'fixa' ? (
        <Campo
          rotulo="Taxa de entrega (R$)"
          keyboardType="decimal-pad"
          placeholder="0,00"
          value={base}
          onChangeText={setBase}
          dica="O mesmo valor para qualquer endereço."
        />
      ) : (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            O cliente paga a taxa base até a distância incluída e mais um valor por km depois disso. A distância é
            medida em linha reta da loja até o endereço marcado no mapa.
          </ThemedText>
          {token ? (
            <CampoEndereco
              valor={local}
              aoMudar={setLocal}
              token={token}
              cidade={restaurante.cidade}
              uf={restaurante.uf}
              rotulo="Endereço da loja no mapa"
              confirmado="✓ Loja marcada no mapa: a distância é medida a partir daqui."
            />
          ) : null}
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="Taxa base (R$)"
                keyboardType="decimal-pad"
                placeholder="5,00"
                value={base}
                onChangeText={setBase}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="Inclui até (km)"
                keyboardType="decimal-pad"
                placeholder="2"
                value={inclusa}
                onChangeText={setInclusa}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="Por km a mais (R$)"
                keyboardType="decimal-pad"
                placeholder="1,50"
                value={porKm}
                onChangeText={setPorKm}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Campo
                rotulo="Entrega até (km)"
                keyboardType="decimal-pad"
                placeholder="Sem limite"
                value={raio}
                onChangeText={setRaio}
              />
            </View>
          </View>
          {exemplo ? (
            <ThemedText type="small" themeColor="textSecondary">
              {exemplo} Cada km começado conta como 1 km.
            </ThemedText>
          ) : null}
          {!temLocal ? (
            <ThemedText type="small" themeColor="textSecondary">
              Marque o endereço da loja no mapa (escolha na lista ou use a localização) para salvar.
            </ThemedText>
          ) : null}
        </>
      )}
      {modo === 'gratis' ? null : (
        <Campo
          rotulo="Entrega grátis a partir de (R$)"
          keyboardType="decimal-pad"
          placeholder="Sem entrega grátis"
          value={gratis}
          onChangeText={setGratis}
          dica="Opcional. Pedidos com produtos a partir desse valor não pagam a entrega (dentro da sua área de entrega)."
        />
      )}
      <Botao titulo="Salvar taxa de entrega" desativado={ocupado || !valido} onPress={salvar} />
      {salvo ? (
        <ThemedText type="small" themeColor="textSecondary">
          ✓ Taxa de entrega salva.
        </ThemedText>
      ) : null}
      <Erro mensagem={erro} />
    </Cartao>
  );
}
