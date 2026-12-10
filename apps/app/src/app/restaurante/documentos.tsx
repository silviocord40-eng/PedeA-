import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Linking, Platform, Pressable, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, API_URL, enviarArquivo, ErroApi, podeVer, type Documento } from '@/lib/api';
import { formatarData } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

const MAX_BYTES = 10 * 1024 * 1024;
const CAMINHO = '/restaurantes/meu/documentos';

type Escolhido = DocumentPicker.DocumentPickerAsset;

/** Documentação do restaurante: o dono guarda arquivos (alvará, contratos, notas...), cada um com um nome. */
export default function DocumentosTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [lista, setLista] = useState<Documento[] | null>(null);
  const [arquivo, setArquivo] = useState<Escolhido | null>(null);
  const [nome, setNome] = useState('');
  const [renomeando, setRenomeando] = useState<{
    id: string;
    nome: string;
  } | null>(null);
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [baixando, setBaixando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setLista(await api<Documento[]>(CAMINHO, { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function chamar(fn: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
      await carregar();
      return true;
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function escolher() {
    setErro(null);
    const r = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
      base64: false,
    });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    if (a.size && a.size > MAX_BYTES) {
      setErro('O arquivo é grande demais (máximo 10 MB).');
      return;
    }
    setArquivo(a);
    if (!nome.trim()) setNome(a.name.replace(/\.[^.]+$/, ''));
  }

  async function enviar() {
    if (!arquivo) return;
    const ok = await chamar(() =>
      enviarArquivo(
        CAMINHO,
        arquivo.file ?? {
          uri: arquivo.uri,
          name: arquivo.name,
          type: arquivo.mimeType ?? 'application/octet-stream',
        },
        { nome: nome.trim() },
        token,
      ),
    );
    if (ok) {
      setArquivo(null);
      setNome('');
    }
  }

  /** PDF, foto e texto abrem na tela; os outros arquivos (Word, Excel, ZIP...) são baixados. */
  function abrir(d: Documento) {
    if (!podeVer(d.tipo)) return baixar(d);
    router.push({ pathname: '/restaurante/documento', params: { id: d.id, nome: d.nome, tipo: d.tipo } });
  }

  async function baixar(d: Documento) {
    setErro(null);
    setBaixando(d.id);
    try {
      const { url } = await api<{ url: string }>(`${CAMINHO}/${d.id}/link`, {
        metodo: 'POST',
        token,
      });
      const endereco = `${API_URL}${url}`;
      if (Platform.OS === 'web') {
        // Na web o arquivo é baixado direto, com o nome original.
        const resposta = await fetch(endereco);
        if (!resposta.ok) throw new Error('falhou');
        const objeto = URL.createObjectURL(await resposta.blob());
        const a = document.createElement('a');
        a.href = objeto;
        a.download = d.nomeArquivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objeto), 10000);
      } else {
        // No celular o navegador abre o arquivo, de onde dá para salvar ou compartilhar.
        await Linking.openURL(endereco);
      }
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível baixar o documento. Tente de novo.');
    } finally {
      setBaixando(null);
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Documentação</ThemedText>
      <ThemedText themeColor="textSecondary">
        Guarde aqui os arquivos do restaurante, como alvará, contrato social, licenças e notas. Dê um nome a cada um
        para achar depois. Só você, dono, vê esta área.
      </ThemedText>

      <Cartao>
        <ThemedText type="smallBold">Enviar documento</ThemedText>
        <Botao
          titulo={arquivo ? 'Trocar arquivo' : 'Escolher arquivo'}
          variante="secundario"
          onPress={escolher}
          desativado={ocupado}
        />
        {arquivo ? (
          <ThemedText type="small" themeColor="textSecondary">
            📎 {arquivo.name}
            {arquivo.size ? ` · ${tamanho(arquivo.size)}` : ''}
          </ThemedText>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            PDF, foto, Word, Excel, texto ou ZIP, até 10 MB.
          </ThemedText>
        )}
        <Campo
          rotulo="Nome do documento"
          placeholder="Ex.: Alvará de funcionamento 2026"
          value={nome}
          maxLength={120}
          onChangeText={setNome}
        />
        <Erro mensagem={renomeando || excluindo ? null : erro} />
        <Botao titulo="Enviar" onPress={enviar} carregando={ocupado} desativado={!arquivo || !nome.trim()} />
      </Cartao>

      {!lista ? <ActivityIndicator /> : null}
      {lista?.length === 0 ? <ThemedText themeColor="textSecondary">Nenhum documento enviado ainda.</ThemedText> : null}
      {lista?.length ? (
        <ThemedText type="small" themeColor="textSecondary">
          {lista.length} {lista.length === 1 ? 'documento' : 'documentos'}
        </ThemedText>
      ) : null}
      {lista?.map((d) => (
        <Cartao key={d.id}>
          {renomeando?.id === d.id ? (
            <>
              <Campo
                rotulo="Novo nome"
                value={renomeando.nome}
                maxLength={120}
                autoFocus
                onChangeText={(t) => setRenomeando({ id: d.id, nome: t })}
              />
              <Erro mensagem={erro} />
              <Linha>
                <Botao titulo="Cancelar" variante="secundario" onPress={() => setRenomeando(null)} />
                <Botao
                  titulo="Salvar"
                  carregando={ocupado}
                  desativado={!renomeando.nome.trim()}
                  onPress={async () => {
                    const ok = await chamar(() =>
                      api(`${CAMINHO}/${d.id}`, {
                        metodo: 'PATCH',
                        token,
                        corpo: { nome: renomeando.nome.trim() },
                      }),
                    );
                    if (ok) setRenomeando(null);
                  }}
                />
              </Linha>
            </>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Abrir ${d.nome}`}
                onPress={() => abrir(d)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  gap: Spacing.two,
                  alignItems: 'center',
                  opacity: pressed ? 0.6 : 1,
                })}>
                <Ionicons name={icone(d.tipo)} size={28} color={tema.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="smallBold">{d.nome}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {d.nomeArquivo} · {tamanho(d.tamanho)} · enviado em {formatarData(d.criadoEm)}
                  </ThemedText>
                  <ThemedText type="small" style={{ color: tema.primary }}>
                    {podeVer(d.tipo) ? 'Toque para abrir' : 'Toque para baixar'}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={20} color={tema.textSecondary} />
              </Pressable>
              {excluindo === d.id ? (
                <View style={{ gap: Spacing.one }}>
                  <ThemedText type="small" style={{ color: tema.danger }}>
                    Excluir {d.nome}? O arquivo será apagado e não dá para desfazer.
                  </ThemedText>
                  <Erro mensagem={erro} />
                  <Linha>
                    <Botao titulo="Cancelar" variante="secundario" onPress={() => setExcluindo(null)} />
                    <Botao
                      titulo="Sim, excluir"
                      carregando={ocupado}
                      onPress={async () => {
                        const ok = await chamar(() =>
                          api(`${CAMINHO}/${d.id}`, {
                            metodo: 'DELETE',
                            token,
                          }),
                        );
                        if (ok) setExcluindo(null);
                      }}
                    />
                  </Linha>
                </View>
              ) : (
                <Linha>
                  <Botao titulo="Baixar" onPress={() => baixar(d)} carregando={baixando === d.id} />
                  <Botao
                    titulo="Renomear"
                    variante="secundario"
                    onPress={() => {
                      setErro(null);
                      setExcluindo(null);
                      setRenomeando({ id: d.id, nome: d.nome });
                    }}
                  />
                  <Botao
                    titulo="Excluir"
                    variante="secundario"
                    onPress={() => {
                      setErro(null);
                      setRenomeando(null);
                      setExcluindo(d.id);
                    }}
                  />
                </Linha>
              )}
            </>
          )}
        </Cartao>
      ))}
    </Tela>
  );
}

function Linha({ children }: { children: React.ReactNode[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: Spacing.two }}>
      {children.map((c, i) => (
        <View key={i} style={{ flex: 1 }}>
          {c}
        </View>
      ))}
    </View>
  );
}

function tamanho(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function icone(tipo: string): keyof typeof Ionicons.glyphMap {
  if (tipo === 'application/pdf') return 'document-text-outline';
  if (tipo.startsWith('image/')) return 'image-outline';
  if (tipo.includes('sheet') || tipo.includes('excel') || tipo === 'text/csv') return 'grid-outline';
  if (tipo === 'application/zip') return 'archive-outline';
  return 'document-outline';
}
