import { router } from 'expo-router';
import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Erro, Tela } from '@/components/ui';
import { api, ErroApi } from '@/lib/api';
import { mascaraCelular, mascaraCnpj } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

export default function CadastroRestaurante() {
  const { token, usuario, atualizarUsuario } = useExigirLogin();
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [telefone, setTelefone] = useState(usuario ? mascaraCelular(usuario.telefone.replace('+55', '')) : '');
  const [endereco, setEndereco] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const completo =
    nome.trim() && cnpj.replace(/\D/g, '').length === 14 && telefone.replace(/\D/g, '').length === 11 && endereco.trim();

  async function cadastrar() {
    setErro(null);
    setEnviando(true);
    try {
      await api('/restaurantes', { metodo: 'POST', token, corpo: { nome, cnpj, telefone, endereco } });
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
      <Campo
        rotulo="Endereço"
        placeholder="Rua, número, bairro"
        dica="Por enquanto atendemos só Vila Velha (ES)."
        value={endereco}
        onChangeText={setEndereco}
      />
      <Erro mensagem={erro} />
      <Botao titulo="Enviar cadastro" onPress={cadastrar} carregando={enviando} desativado={!completo} />
    </Tela>
  );
}
