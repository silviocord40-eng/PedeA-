import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { CampoFoto } from '@/components/campo-foto';
import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Erro, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { api, ErroApi } from '@/lib/api';
import { mascaraCelular, mascaraCnpj } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

export default function CadastroRestaurante() {
  const { token, usuario, atualizarUsuario } = useExigirLogin();
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [telefone, setTelefone] = useState(usuario ? mascaraCelular(usuario.telefone.replace('+55', '')) : '');
  const [endereco, setEndereco] = useState('');
  const [cidade, setCidade] = useState('Vila Velha');
  const [uf, setUf] = useState('ES');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [fotoUrl, setFotoUrl] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const completo =
    nome.trim() &&
    cnpj.replace(/\D/g, '').length === 14 &&
    telefone.replace(/\D/g, '').length === 11 &&
    endereco.trim() &&
    cidade.trim() &&
    /^[A-Za-z]{2}$/.test(uf);

  async function cadastrar() {
    setErro(null);
    setEnviando(true);
    try {
      await api('/restaurantes', {
        metodo: 'POST',
        token,
        corpo: { nome, cnpj, telefone, endereco, cidade, uf: uf.toUpperCase(), logoUrl, fotoUrl },
      });
      await atualizarUsuario();
      router.replace('/restaurante');
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Cadastre seu restaurante</ThemedText>
      <ThemedText themeColor="textSecondary">
        Depois do cadastro, nossa equipe confere os dados. Com a aprovação, você usa o PedeAí grátis por 30 dias.
      </ThemedText>
      <Campo rotulo="Nome do restaurante" placeholder="Ex.: Moqueca da Praia" value={nome} onChangeText={setNome} />
      <Campo
        rotulo="CNPJ"
        placeholder="00.000.000/0000-00"
        keyboardType="number-pad"
        value={cnpj}
        onChangeText={(t) => setCnpj(mascaraCnpj(t))}
      />
      <Campo
        rotulo="Celular do restaurante"
        placeholder="(27) 99999-9999"
        keyboardType="phone-pad"
        value={telefone}
        onChangeText={(t) => setTelefone(mascaraCelular(t))}
      />
      <Campo rotulo="Endereço" placeholder="Rua, número, bairro" value={endereco} onChangeText={setEndereco} />
      <View style={{ flexDirection: 'row', gap: Spacing.two }}>
        <View style={{ flex: 3 }}>
          <Campo rotulo="Cidade" value={cidade} onChangeText={setCidade} autoCapitalize="words" />
        </View>
        <View style={{ flex: 1 }}>
          <Campo
            rotulo="Estado"
            placeholder="ES"
            maxLength={2}
            autoCapitalize="characters"
            value={uf}
            onChangeText={(t) => setUf(t.replace(/[^A-Za-z]/g, '').toUpperCase())}
          />
        </View>
      </View>
      <CampoFoto
        rotulo="Logomarca (opcional)"
        valor={logoUrl}
        aoMudar={setLogoUrl}
        dica="Aparece na lista de restaurantes e no seu cardápio."
      />
      <CampoFoto
        rotulo="Foto do restaurante (opcional)"
        valor={fotoUrl}
        aoMudar={setFotoUrl}
        formato="largo"
        dica="Uma foto do salão, da fachada ou do seu prato mais famoso. Aparece no topo do cardápio."
      />
      <Erro mensagem={erro} />
      <Botao titulo="Enviar cadastro" onPress={cadastrar} carregando={enviando} desativado={!completo} />
    </Tela>
  );
}
