import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { MapaEndereco } from '@/components/mapa-endereco';
import { ThemedText } from '@/components/themed-text';
import { Campo } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi } from '@/lib/api';
import { consultaDoMapa, verNoMapa } from '@/lib/mapa';

export interface EnderecoEscolhido {
  endereco: string;
  latitude: number | null;
  longitude: number | null;
}

interface Sugestao {
  id: string;
  principal: string;
  secundario: string;
}

const novaSessao = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/**
 * Endereço de entrega com a busca do Google Maps: o cliente digita, escolhe a sugestão e o pedido leva o ponto
 * exato, que o entregador abre no Maps. "Usar minha localização" marca onde o cliente está agora.
 * Sem a chave do Google no servidor, o cliente digita o endereço e confere no mapa.
 */
export function CampoEndereco({
  valor,
  aoMudar,
  token,
  cidade,
  uf,
  rotulo = 'Endereço de entrega',
  confirmado = '✓ Local confirmado no mapa: o entregador vai direto a este ponto.',
}: {
  valor: EnderecoEscolhido;
  aoMudar: (v: EnderecoEscolhido) => void;
  token: string;
  cidade?: string | null;
  uf?: string | null;
  rotulo?: string;
  /** Texto quando o ponto está marcado no mapa. */
  confirmado?: string;
}) {
  const tema = useTheme();
  const [busca, setBusca] = useState<boolean | null>(null);
  const [sugestoes, setSugestoes] = useState<Sugestao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [localizando, setLocalizando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const sessao = useRef(novaSessao());
  const ultimaBusca = useRef('');

  useEffect(() => {
    api<{ disponivel: boolean }>('/enderecos/busca', { token })
      .then((r) => setBusca(r.disponivel))
      .catch(() => setBusca(false));
  }, [token]);

  // Busca sugestões um instante depois que o cliente para de digitar (e só se ele ainda não escolheu o ponto).
  useEffect(() => {
    const texto = valor.endereco.trim();
    if (!busca || valor.latitude != null || texto.length < 4 || texto === ultimaBusca.current) {
      if (texto.length < 4) setSugestoes([]);
      return;
    }
    const t = setTimeout(async () => {
      ultimaBusca.current = texto;
      setCarregando(true);
      try {
        const q = new URLSearchParams({ texto, sessao: sessao.current, ...(cidade ? { cidade } : {}) });
        setSugestoes(await api<Sugestao[]>(`/enderecos/sugestoes?${q}`, { token }));
      } catch {
        setSugestoes([]);
      } finally {
        setCarregando(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [valor.endereco, valor.latitude, busca, token, cidade]);

  async function escolher(s: Sugestao) {
    setSugestoes([]);
    setAviso(null);
    try {
      const q = new URLSearchParams({ id: s.id, sessao: sessao.current });
      const r = await api<EnderecoEscolhido>(`/enderecos/detalhe?${q}`, { token });
      ultimaBusca.current = r.endereco;
      aoMudar(r);
    } catch (e) {
      setAviso(e instanceof ErroApi ? e.message : 'Não foi possível usar esse endereço.');
    } finally {
      sessao.current = novaSessao();
    }
  }

  async function usarLocalizacao() {
    setAviso(null);
    setLocalizando(true);
    try {
      const permissao = await Location.requestForegroundPermissionsAsync();
      if (permissao.status !== 'granted') {
        setAviso('Sem permissão de localização. Digite o endereço.');
        return;
      }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const { latitude, longitude } = p.coords;
      const q = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) });
      const r = await api<{ endereco: string | null }>(`/enderecos/reverso?${q}`, { token }).catch(() => ({
        endereco: null,
      }));
      setSugestoes([]);
      const endereco = r.endereco ?? valor.endereco;
      ultimaBusca.current = endereco;
      aoMudar({ endereco, latitude, longitude });
      setAviso(
        r.endereco
          ? 'Confira o número da casa: a localização do celular pode variar alguns metros.'
          : 'Localização marcada no mapa. Escreva também a rua e o número para o entregador.',
      );
    } catch {
      setAviso('Não conseguimos pegar sua localização. Digite o endereço.');
    } finally {
      setLocalizando(false);
    }
  }

  const temPonto = valor.latitude != null && valor.longitude != null;
  const texto = valor.endereco.trim();
  // Para o mapa: o ponto exato ou o texto com a cidade da loja.
  const noMapa = temPonto
    ? consultaDoMapa(texto, valor)
    : texto.length >= 8
      ? cidade && !texto.toLowerCase().includes(cidade.toLowerCase())
        ? `${texto}, ${cidade} - ${uf ?? ''}`
        : texto
      : null;

  return (
    <View style={{ gap: Spacing.two }}>
      <Campo
        rotulo={rotulo}
        placeholder={busca ? 'Comece a digitar: rua e número' : 'Rua, número e bairro'}
        value={valor.endereco}
        onChangeText={(endereco) => aoMudar({ endereco, latitude: null, longitude: null })}
        autoComplete="street-address"
      />
      {carregando ? <ActivityIndicator /> : null}
      {sugestoes.length ? (
        <View style={[estilos.lista, { borderColor: tema.border, backgroundColor: tema.backgroundElement }]}>
          {sugestoes.map((s, i) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`${s.principal}, ${s.secundario}`}
              onPress={() => escolher(s)}
              style={[
                estilos.sugestao,
                i > 0 && { borderTopColor: tema.border, borderTopWidth: StyleSheet.hairlineWidth },
              ]}>
              <ThemedText type="smallBold">📍 {s.principal}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {s.secundario}
              </ThemedText>
            </Pressable>
          ))}
          <ThemedText type="small" themeColor="textSecondary" style={{ padding: Spacing.two, textAlign: 'right' }}>
            Google Maps
          </ThemedText>
        </View>
      ) : null}
      <Pressable accessibilityRole="button" onPress={usarLocalizacao} disabled={localizando}>
        <ThemedText type="small" style={{ color: tema.primary }}>
          {localizando ? 'Pegando sua localização…' : '🎯 Usar minha localização'}
        </ThemedText>
      </Pressable>
      <ThemedText type="small" style={{ color: temPonto ? tema.success : tema.textSecondary }}>
        {temPonto
          ? confirmado
          : busca
            ? 'Escolha uma sugestão da lista ou use sua localização para o entregador achar o lugar exato.'
            : 'Confira no mapa se o endereço está certo.'}
      </ThemedText>
      {aviso ? (
        <ThemedText type="small" themeColor="textSecondary">
          {aviso}
        </ThemedText>
      ) : null}
      {noMapa ? (
        <View style={{ gap: Spacing.one }}>
          <MapaEndereco endereco={noMapa} />
          <Pressable accessibilityRole="button" onPress={() => verNoMapa(texto, valor)}>
            <ThemedText type="small" style={{ color: tema.primary }}>
              Conferir no Google Maps
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  lista: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  sugestao: { padding: Spacing.two, gap: 2 },
});
