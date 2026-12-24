import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';

import { AtendimentoDaLoja } from '@/components/atendimento-da-loja';
import { CampoFoto } from '@/components/campo-foto';
import { EditorHorarios, horariosDe, type Semana, semanaDe, semanaValida } from '@/components/editor-horarios';
import { LinkDePedidos } from '@/components/link-pedidos';
import { MesasDaLoja } from '@/components/mesas-da-loja';
import { PagamentosDaLoja } from '@/components/pagamentos-da-loja';
import { TaxaEntrega } from '@/components/taxa-entrega';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type MeuRestaurante, resumoHorarios } from '@/lib/api';
import { gerarSlug, mascaraCelular, mascaraCnpj } from '@/lib/formatar';
import { useSessao } from '@/lib/sessao';
import { useExigirLogin } from '@/lib/use-exigir-login';

/** Cadastro da loja: nome, logo, imagem, endereço, descrição, dias e horário, link, atendimento nas mesas ou
 * somente delivery, entrega e retirada, taxa de entrega, como receber os pagamentos (só o dono) e o cadastro das mesas com o QR Code. Os acessos das funções têm ícone próprio no painel. */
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
      <AtendimentoDaLoja restaurante={restaurante} aoMudar={aoMudar} />
      <AjustesLoja restaurante={restaurante} aoMudar={aoMudar} />
      <TaxaEntrega restaurante={restaurante} aoMudar={aoMudar} />
      {restaurante.acesso.dono ? <PagamentosDaLoja /> : null}
      {restaurante.atendeMesas ? <MesasDaLoja restaurante={restaurante} aoMudar={aoMudar} /> : null}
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
            ? 'O cliente fala com a loja por este número: no botão "Falar com o restaurante" do cardápio e do pedido, e no botão verde do canto. Vazio, o cliente fala com o celular do cadastro da loja e o botão do canto fala com a equipe do PedeAí.'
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

/** Mostra só o resumo da semana; os campos aparecem ao tocar em Alterar horários e somem ao salvar. */
function HorariosLoja({ restaurante, aoMudar }: Props) {
  const [editando, setEditando] = useState(false);
  const [semana, setSemana] = useState<Semana>(semanaDe(restaurante.horarios));
  const { salvar, erro, ocupado, salvo } = useSalvarLoja((r) => {
    aoMudar(r);
    setEditando(false);
  });
  const mudou = JSON.stringify(horariosDe(semana)) !== JSON.stringify(restaurante.horarios);
  const valida = semanaValida(semana);
  if (!editando) {
    const resumo = resumoHorarios(restaurante.horarios);
    return (
      <Cartao>
        <ThemedText type="smallBold">Dias e horário de atendimento</ThemedText>
        {resumo.length ? (
          resumo.map((linha) => (
            <ThemedText key={linha} type="small">
              {linha}
            </ThemedText>
          ))
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Nenhum horário informado.
          </ThemedText>
        )}
        <Botao
          titulo={salvo ? 'Salvo!' : resumo.length ? 'Alterar horários' : 'Informar horários'}
          variante="secundario"
          onPress={() => {
            setSemana(semanaDe(restaurante.horarios));
            setEditando(true);
          }}
        />
      </Cartao>
    );
  }
  return (
    <Cartao>
      <ThemedText type="smallBold">Dias e horário de atendimento</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Toque no dia para mudar o horário. O cliente vê no cardápio; para receber pedidos, abra a loja na tela inicial.
      </ThemedText>
      <EditorHorarios semana={semana} aoMudar={setSemana} />
      {!valida ? <Erro mensagem="Confira os horários: use o formato 11:00." /> : <Erro mensagem={erro} />}
      <Botao
        titulo="Salvar horários"
        carregando={ocupado}
        desativado={!mudou || !valida}
        onPress={() => salvar({ horarios: horariosDe(semana) })}
      />
      <Botao titulo="Cancelar" variante="secundario" desativado={ocupado} onPress={() => setEditando(false)} />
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

