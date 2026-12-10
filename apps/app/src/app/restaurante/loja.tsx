import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Switch, View } from 'react-native';

import { CampoEndereco, type EnderecoEscolhido } from '@/components/campo-endereco';
import { CampoFoto } from '@/components/campo-foto';
import { EditorHorarios, horariosDe, type Semana, semanaDe, semanaValida } from '@/components/editor-horarios';
import { LinkDePedidos } from '@/components/link-pedidos';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  api,
  type Area,
  AREAS,
  type Cargo,
  ErroApi,
  type MeuRestaurante,
  ROTULO_AREA,
  ROTULO_CARGO,
} from '@/lib/api';
import {
  formatarDistancia,
  formatarPreco,
  gerarSlug,
  kmParaCampo,
  lerKm,
  lerPreco,
  mascaraCelular,
  mascaraCnpj,
  precoParaCampo,
} from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Cadastro da loja: nome, logo, imagem, endereço, descrição, dias e horário, link, entrega e retirada. */
export default function MinhaLojaTela() {
  const { token } = useExigirLogin();
  const [restaurante, setRestaurante] = useState<MeuRestaurante | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api<MeuRestaurante>('/restaurantes/meu', { token })
        .then(setRestaurante)
        .catch((e) => setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.'));
    }, [token]),
  );

  if (!restaurante) {
    return <Tela>{erro ? <Erro mensagem={erro} /> : <ActivityIndicator />}</Tela>;
  }
  const aoMudar = (r: Partial<MeuRestaurante>) => setRestaurante({ ...restaurante, ...r });
  return (
    <Tela>
      <ThemedText type="subtitle">Minha loja</ThemedText>
      <DadosLoja restaurante={restaurante} aoMudar={aoMudar} />
      <FotosLoja restaurante={restaurante} aoMudar={aoMudar} />
      <HorariosLoja restaurante={restaurante} aoMudar={aoMudar} />
      <LinkDePedidos token={token} aprovado={restaurante.situacao === 'aprovado'} />
      <EditarLink restaurante={restaurante} aoMudar={aoMudar} />
      <AjustesLoja restaurante={restaurante} aoMudar={aoMudar} />
      <TaxaEntrega restaurante={restaurante} aoMudar={aoMudar} />
      {restaurante.acesso.dono ? <AcessosPorFuncao restaurante={restaurante} aoMudar={aoMudar} /> : null}
      <Cartao>
        <ThemedText type="smallBold">Dados fiscais</ThemedText>
        <ThemedText type="small">CNPJ: {mascaraCnpj(restaurante.cnpj)}</ThemedText>
        <ThemedText type="small">Celular: {mascaraCelular(restaurante.telefone.replace('+55', ''))}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Para mudar o CNPJ ou o celular, fale com o suporte do PedeAí.
        </ThemedText>
      </Cartao>
    </Tela>
  );
}

type Props = { restaurante: MeuRestaurante; aoMudar: (r: Partial<MeuRestaurante>) => void };

/** Salva mudanças da loja e mostra o erro, se houver. */
function useSalvarLoja(aoMudar: Props['aoMudar']) {
  const { token } = useSessao();
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [salvo, setSalvo] = useState(false);
  async function salvar(dados: Record<string, unknown>) {
    setErro(null);
    setSalvo(false);
    setOcupado(true);
    try {
      aoMudar(await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo: dados }));
      setSalvo(true);
      setTimeout(() => setSalvo(false), 2500);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }
  return { salvar, erro, ocupado, salvo };
}

function DadosLoja({ restaurante, aoMudar }: Props) {
  const [nome, setNome] = useState(restaurante.nome);
  const [endereco, setEndereco] = useState(restaurante.enderecoTexto);
  const [descricao, setDescricao] = useState(restaurante.descricao ?? '');
  const whatsappSalvo = mascaraCelular((restaurante.whatsapp ?? '').replace('+55', ''));
  const [whatsapp, setWhatsapp] = useState(whatsappSalvo);
  const { salvar, erro, ocupado, salvo } = useSalvarLoja(aoMudar);
  const digitosWhatsapp = whatsapp.replace(/\D/g, '').length;
  const whatsappOk = digitosWhatsapp === 0 || digitosWhatsapp >= 10;
  const mudou =
    nome.trim() !== restaurante.nome ||
    endereco.trim() !== restaurante.enderecoTexto ||
    descricao.trim() !== (restaurante.descricao ?? '') ||
    whatsapp !== whatsappSalvo;
  return (
    <Cartao>
      <ThemedText type="smallBold">Dados da loja</ThemedText>
      <Campo rotulo="Nome do restaurante" value={nome} onChangeText={setNome} />
      <Campo rotulo="Endereço" placeholder="Rua, número, bairro" value={endereco} onChangeText={setEndereco} />
      <Campo
        rotulo="Descrição"
        placeholder="Ex.: Moquecas e frutos do mar desde 1998, na beira da praia."
        value={descricao}
        onChangeText={setDescricao}
        multiline
        dica="Aparece no topo do cardápio que o cliente abre pelo link."
      />
      <Campo
        rotulo="WhatsApp da loja"
        placeholder="(27) 99999-9999"
        keyboardType="phone-pad"
        autoComplete="tel"
        value={whatsapp}
        onChangeText={(t) => setWhatsapp(mascaraCelular(t))}
        dica={
          whatsappOk
            ? 'O botão verde de WhatsApp do seu cardápio abre uma conversa com este número. Vazio, ele fala com a equipe do PedeAí.'
            : 'Informe o número com DDD.'
        }
      />
      <Erro mensagem={erro} />
      <Botao
        titulo={salvo ? 'Salvo!' : 'Salvar dados da loja'}
        carregando={ocupado}
        desativado={!mudou || !nome.trim() || !endereco.trim() || !whatsappOk}
        onPress={() =>
          salvar({
            nome: nome.trim(),
            endereco: endereco.trim(),
            descricao: descricao.trim() || null,
            whatsapp: whatsapp.trim() || null,
          })
        }
      />
    </Cartao>
  );
}

function HorariosLoja({ restaurante, aoMudar }: Props) {
  const [semana, setSemana] = useState<Semana>(semanaDe(restaurante.horarios));
  const { salvar, erro, ocupado, salvo } = useSalvarLoja(aoMudar);
  const mudou = JSON.stringify(horariosDe(semana)) !== JSON.stringify(restaurante.horarios);
  const valida = semanaValida(semana);
  return (
    <Cartao>
      <ThemedText type="smallBold">Dias e horário de atendimento</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        O cliente vê esses horários no cardápio. Para receber pedidos, abra a loja na tela inicial.
      </ThemedText>
      <EditorHorarios semana={semana} aoMudar={setSemana} />
      {!valida ? <Erro mensagem="Confira os horários: use o formato 11:00." /> : <Erro mensagem={erro} />}
      <Botao
        titulo={salvo ? 'Salvo!' : 'Salvar horários'}
        carregando={ocupado}
        desativado={!mudou || !valida}
        onPress={() => salvar({ horarios: horariosDe(semana) })}
      />
    </Cartao>
  );
}

/** Trocar o endereço do link de pedidos, com aviso de link em uso. */
function EditarLink({ restaurante, aoMudar }: Props) {
  const { token } = useSessao();
  const tema = useTheme();
  const [aberto, setAberto] = useState(false);
  const [link, setLink] = useState(restaurante.slug);
  const [situacao, setSituacao] = useState<{ disponivel: boolean; motivo?: string; sugestao?: string } | null>(null);
  const { salvar, erro, ocupado } = useSalvarLoja((r) => {
    aoMudar(r);
    setAberto(false);
  });
  const slug = gerarSlug(link).replace(/-+$/, '');

  useEffect(() => {
    if (!aberto || !token || slug === restaurante.slug || slug.length < 3) {
      setSituacao(null);
      return;
    }
    const espera = setTimeout(() => {
      api<{ disponivel: boolean; motivo?: string; sugestao?: string }>(
        `/restaurantes/link-disponivel?link=${encodeURIComponent(slug)}`,
        { token },
      )
        .then(setSituacao)
        .catch(() => setSituacao(null));
    }, 400);
    return () => clearTimeout(espera);
  }, [aberto, slug, token, restaurante.slug]);

  const origem = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.host : 'pedeai';
  if (!aberto) {
    return <Botao titulo="Trocar o endereço do link" variante="secundario" onPress={() => setAberto(true)} />;
  }
  return (
    <Cartao>
      <Campo
        rotulo="Endereço do link"
        autoCapitalize="none"
        value={link}
        onChangeText={(t) => setLink(gerarSlug(t))}
        dica={`${origem}/r/${slug}. O link antigo para de funcionar: atualize o WhatsApp e o Instagram.`}
      />
      {situacao ? (
        situacao.disponivel ? (
          <ThemedText type="small" style={{ color: tema.success }}>
            Link disponível
          </ThemedText>
        ) : (
          <View style={{ gap: Spacing.half }}>
            <ThemedText type="small" style={{ color: tema.danger }}>
              {situacao.motivo}
            </ThemedText>
            {situacao.sugestao ? (
              <Pressable accessibilityRole="button" onPress={() => setLink(situacao.sugestao!)}>
                <ThemedText type="small" style={{ color: tema.primary }}>
                  Usar {situacao.sugestao}
                </ThemedText>
              </Pressable>
            ) : null}
          </View>
        )
      ) : null}
      <Erro mensagem={erro} />
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Botao
            titulo="Salvar link"
            carregando={ocupado}
            desativado={slug.length < 3 || slug === restaurante.slug || situacao?.disponivel === false}
            onPress={() => salvar({ slug })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Botao
            titulo="Cancelar"
            variante="secundario"
            onPress={() => {
              setLink(restaurante.slug);
              setAberto(false);
            }}
          />
        </View>
      </View>
    </Cartao>
  );
}

function AjustesLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const [tempos, setTempos] = useState({
    entregaMin: String(restaurante.tempoEntregaMin),
    entregaMax: String(restaurante.tempoEntregaMax),
    retiradaMin: String(restaurante.tempoRetiradaMin),
    retiradaMax: String(restaurante.tempoRetiradaMax),
  });
  const mudarTempo = (campo: keyof typeof tempos, valor: string) =>
    setTempos((t) => ({ ...t, [campo]: valor.replace(/\D/g, '').slice(0, 3) }));
  const temposMudaram =
    Number(tempos.entregaMin) !== restaurante.tempoEntregaMin ||
    Number(tempos.entregaMax) !== restaurante.tempoEntregaMax ||
    Number(tempos.retiradaMin) !== restaurante.tempoRetiradaMin ||
    Number(tempos.retiradaMax) !== restaurante.tempoRetiradaMax;
  const temposValidos =
    Object.values(tempos).every((v) => Number(v) >= 1 && Number(v) <= 240) &&
    Number(tempos.entregaMin) <= Number(tempos.entregaMax) &&
    Number(tempos.retiradaMin) <= Number(tempos.retiradaMax);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function salvar(dados: Record<string, unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      aoMudar(
        await api<MeuRestaurante>('/restaurantes/meu', {
          metodo: 'PATCH',
          token,
          corpo: dados,
        }),
      );
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Entrega e retirada</ThemedText>
      <Botao
        titulo={restaurante.aceitaDelivery ? 'Parar de fazer entregas' : 'Voltar a fazer entregas'}
        variante="secundario"
        desativado={ocupado}
        onPress={() => salvar({ aceitaDelivery: !restaurante.aceitaDelivery })}
      />
      <Botao
        titulo={restaurante.aceitaRetirada ? 'Parar a retirada na loja' : 'Aceitar retirada na loja'}
        variante="secundario"
        desativado={ocupado}
        onPress={() => salvar({ aceitaRetirada: !restaurante.aceitaRetirada })}
      />
      <ThemedText type="smallBold">Tempo que o cliente vê (minutos)</ThemedText>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Entrega: de"
            keyboardType="number-pad"
            value={tempos.entregaMin}
            onChangeText={(v) => mudarTempo('entregaMin', v)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="até"
            keyboardType="number-pad"
            value={tempos.entregaMax}
            onChangeText={(v) => mudarTempo('entregaMax', v)}
          />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Retirada: de"
            keyboardType="number-pad"
            value={tempos.retiradaMin}
            onChangeText={(v) => mudarTempo('retiradaMin', v)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="até"
            keyboardType="number-pad"
            value={tempos.retiradaMax}
            onChangeText={(v) => mudarTempo('retiradaMax', v)}
          />
        </View>
      </View>
      {temposMudaram ? (
        <Botao
          titulo="Salvar tempos"
          desativado={ocupado || !temposValidos}
          onPress={() =>
            salvar({
              tempoEntregaMin: Number(tempos.entregaMin),
              tempoEntregaMax: Number(tempos.entregaMax),
              tempoRetiradaMin: Number(tempos.retiradaMin),
              tempoRetiradaMax: Number(tempos.retiradaMax),
            })
          }
        />
      ) : null}
      <Erro mensagem={erro} />
    </Cartao>
  );
}

/**
 * Taxa de entrega: fixa, ou pela distância da loja até o cliente (taxa base até alguns km, mais um valor por km).
 * Para cobrar por distância, a loja marca o seu endereço no mapa.
 */
function TaxaEntrega({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const [modo, setModo] = useState<'fixa' | 'distancia'>(restaurante.taxaPorKmCentavos !== null ? 'distancia' : 'fixa');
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
    baseCentavos !== null &&
    gratisOk &&
    (modo === 'fixa' ||
      (porKmCentavos !== null &&
        inclusaMetros !== null &&
        temLocal &&
        (!raio.trim() || (raioMetros !== null && raioMetros >= 100))));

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
        modo === 'fixa'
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
      <ThemedText type="smallBold">Taxa de entrega</ThemedText>
      <Pilulas
        opcoes={[
          { valor: 'fixa', rotulo: 'Taxa fixa' },
          { valor: 'distancia', rotulo: 'Pela distância' },
        ]}
        valor={modo}
        aoEscolher={(m) => {
          setModo(m);
          setSalvo(false);
        }}
      />
      {modo === 'fixa' ? (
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
      <Campo
        rotulo="Entrega grátis a partir de (R$)"
        keyboardType="decimal-pad"
        placeholder="Sem entrega grátis"
        value={gratis}
        onChangeText={setGratis}
        dica="Opcional. Pedidos com produtos a partir desse valor não pagam a entrega (dentro da sua área de entrega)."
      />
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

/** Logomarca e foto do restaurante: salvam assim que a foto termina de enviar. */
function FotosLoja({
  restaurante,
  aoMudar,
}: {
  restaurante: MeuRestaurante;
  aoMudar: (r: Partial<MeuRestaurante>) => void;
}) {
  const { token } = useSessao();
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(dados: { logoUrl?: string | null; fotoUrl?: string | null }) {
    setErro(null);
    try {
      const r = await api<MeuRestaurante>('/restaurantes/meu', { metodo: 'PATCH', token, corpo: dados });
      aoMudar({ logoUrl: r.logoUrl, fotoUrl: r.fotoUrl });
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  return (
    <Cartao>
      <CampoFoto rotulo="Logomarca" valor={restaurante.logoUrl} aoMudar={(logoUrl) => salvar({ logoUrl })} />
      <CampoFoto
        rotulo="Foto do restaurante"
        valor={restaurante.fotoUrl}
        aoMudar={(fotoUrl) => salvar({ fotoUrl })}
        formato="largo"
        dica="Aparece no topo do seu cardápio."
      />
      <Erro mensagem={erro} />
    </Cartao>
  );
}

const CARGOS = Object.entries(ROTULO_CARGO).map(([valor, rotulo]) => ({ valor: valor as Cargo, rotulo }));

/** O dono escolhe o que cada função pode acessar no painel. Salva a cada chave. */
function AcessosPorFuncao({ restaurante, aoMudar }: Props) {
  const { token } = useSessao();
  const tema = useTheme();
  const [cargo, setCargo] = useState<Cargo>('garcom');
  const [erro, setErro] = useState<string | null>(null);
  const permissoes = restaurante.permissoesCargos;
  const areas = permissoes[cargo] ?? [];

  async function mudar(novas: Area[]) {
    setErro(null);
    const antes = permissoes;
    aoMudar({ permissoesCargos: { ...permissoes, [cargo]: novas } });
    try {
      await api('/restaurantes/meu', { metodo: 'PATCH', token, corpo: { permissoesCargos: { [cargo]: novas } } });
    } catch (e) {
      aoMudar({ permissoesCargos: antes });
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }

  return (
    <Cartao>
      <ThemedText type="smallBold">Funções e acessos</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Escolha a função e marque o que ela pode acessar no painel. Cadastrar profissionais e mudar os acessos é só com
        você.
      </ThemedText>
      <Pilulas opcoes={CARGOS} valor={cargo} aoEscolher={setCargo} />
      {AREAS.map((area) => {
        const ligado = areas.includes(area);
        return (
          <View key={area} style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <ThemedText type="small" style={{ flex: 1 }}>
              {ROTULO_AREA[area]}
            </ThemedText>
            <Switch
              accessibilityLabel={`${ROTULO_CARGO[cargo]}: ${ROTULO_AREA[area]}`}
              value={ligado}
              onValueChange={(v) => mudar(v ? [...areas, area] : areas.filter((a) => a !== area))}
              trackColor={{ true: tema.primary, false: tema.border }}
              thumbColor="#ffffff"
            />
          </View>
        );
      })}
      <Erro mensagem={erro} />
    </Cartao>
  );
}
