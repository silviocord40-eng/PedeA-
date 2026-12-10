import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Botao, Campo, Cartao, Erro, Pilulas, Tela } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api, ErroApi, type Recebimento } from '@/lib/api';
import { formatarData, lerPreco, mascaraCep, mascaraCnpj, mascaraCpf } from '@/lib/formatar';
import { useExigirLogin } from '@/lib/use-exigir-login';

type Pessoa = 'cnpj' | 'cpf';
type TipoEmpresa = 'MEI' | 'LIMITED' | 'INDIVIDUAL' | 'ASSOCIATION';

const VAZIO = {
  email: '',
  documento: '',
  faturamento: '',
  cep: '',
  endereco: '',
  numero: '',
  complemento: '',
  bairro: '',
  nascimento: '',
};
const digitos = (t: string) => t.replace(/\D/g, '');

/** "31/12/1980" vira "1980-12-31"; null se a data não estiver completa. */
function lerData(texto: string): string | null {
  const m = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function mascaraData(valor: string): string {
  const d = digitos(valor).slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/**
 * Receber pelo app: o restaurante abre a conta de recebimento e o dinheiro dos pedidos pagos com Pix ou
 * cartão pelo app vai direto para ela. Depois, transfere para a conta bancária da loja.
 */
export default function RecebimentoTela() {
  const { token } = useExigirLogin();
  const tema = useTheme();
  const [situacao, setSituacao] = useState<Recebimento | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [pessoa, setPessoa] = useState<Pessoa>('cnpj');
  const [tipoEmpresa, setTipoEmpresa] = useState<TipoEmpresa | null>(null);
  const [jaTenhoConta, setJaTenhoConta] = useState(false);
  const [contaId, setContaId] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    if (!token) return;
    try {
      setSituacao(await api<Recebimento>('/restaurantes/meu/recebimento', { token }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const campo = (k: keyof typeof VAZIO) => (t: string) => setForm((f) => ({ ...f, [k]: t }));
  const faturamento = form.faturamento.trim() ? lerPreco(form.faturamento) : null;
  const documento = digitos(form.documento);
  const completo =
    /\S+@\S+\.\S+/.test(form.email) &&
    (documento.length === 0 || documento.length === (pessoa === 'cpf' ? 11 : 14)) &&
    (pessoa === 'cnpj' ? !!tipoEmpresa : documento.length === 11 && !!lerData(form.nascimento)) &&
    !!faturamento &&
    digitos(form.cep).length === 8 &&
    !!form.endereco.trim() &&
    !!form.numero.trim() &&
    !!form.bairro.trim();

  async function enviar(corpo: Record<string, unknown>, metodo: 'POST' | 'DELETE' = 'POST') {
    setErro(null);
    setOcupado(true);
    try {
      setSituacao(await api<Recebimento>('/restaurantes/meu/recebimento', { metodo, token, corpo }));
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Algo deu errado.');
    } finally {
      setOcupado(false);
    }
  }

  function abrirConta() {
    enviar({
      email: form.email.trim(),
      ...(documento ? { cpfCnpj: documento } : {}),
      faturamentoMensalCentavos: faturamento,
      cep: digitos(form.cep),
      endereco: form.endereco.trim(),
      numero: form.numero.trim(),
      complemento: form.complemento.trim() || undefined,
      bairro: form.bairro.trim(),
      ...(pessoa === 'cpf' ? { nascimento: lerData(form.nascimento) } : { tipoEmpresa }),
    });
  }

  if (!situacao) {
    return (
      <Tela>
        {erro ? <Erro mensagem={erro} /> : <ActivityIndicator style={{ marginTop: Spacing.five }} />}
      </Tela>
    );
  }

  return (
    <Tela>
      <ThemedText type="subtitle">Receber pelo app</ThemedText>
      <ThemedText themeColor="textSecondary">
        Quando o cliente paga com Pix ou cartão pelo app, o dinheiro vai direto para a conta de recebimento do
        restaurante, no Asaas. O PedeAí não fica com nenhuma parte do valor dos pedidos: só a tarifa do Asaas é
        descontada. De lá, você transfere para a conta bancária da loja (ou liga a transferência automática).
      </ThemedText>

      {situacao.ativo ? (
        <Cartao>
          <ThemedText type="smallBold" style={{ color: tema.success }}>
            ✓ Recebendo pelo app
          </ThemedText>
          <ThemedText type="small">
            Seus clientes já podem pagar com Pix e cartão pelo app
            {situacao.conectadaEm ? ` (desde ${formatarData(situacao.conectadaEm)})` : ''}.
          </ThemedText>
          {situacao.email ? (
            <ThemedText type="small" themeColor="textSecondary">
              Enviamos para {situacao.email} o convite para ativar a conta. Para sacar o dinheiro, abra o e-mail, crie
              a senha, envie os documentos pedidos e cadastre a conta bancária da loja no Asaas.
            </ThemedText>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary" selectable>
            Conta: {situacao.contaId}
          </ThemedText>
          <Botao
            titulo="Parar de receber pelo app"
            variante="secundario"
            carregando={ocupado}
            onPress={() => enviar({}, 'DELETE')}
          />
        </Cartao>
      ) : !situacao.exigeConta ? (
        <Cartao>
          <ThemedText type="small">
            O app está em modo de teste: os pagamentos são simulados e nada é cobrado. Abra a conta abaixo para já
            deixar tudo pronto para quando os pagamentos de verdade forem ligados.
          </ThemedText>
        </Cartao>
      ) : (
        <Cartao>
          <ThemedText type="small">
            Enquanto a conta não for aberta, seus clientes só podem pagar na entrega ou na retirada.
          </ThemedText>
        </Cartao>
      )}

      {situacao.ativo ? null : jaTenhoConta ? (
        <Cartao>
          <ThemedText type="smallBold">Já tenho conta no Asaas</ThemedText>
          <Campo
            rotulo="ID da carteira (walletId)"
            placeholder="Ex.: 0a1b2c3d-..."
            autoCapitalize="none"
            value={contaId}
            onChangeText={setContaId}
            dica="No app do Asaas: Minha conta > Integrações > Chave da carteira."
          />
          <Botao
            titulo="Receber nesta conta"
            carregando={ocupado}
            desativado={contaId.trim().length < 8}
            onPress={() => enviar({ contaId: contaId.trim() })}
          />
          <Botao titulo="Abrir uma conta nova" variante="secundario" onPress={() => setJaTenhoConta(false)} />
        </Cartao>
      ) : (
        <Cartao>
          <ThemedText type="smallBold">Abrir conta de recebimento</ThemedText>
          <Pilulas
            opcoes={[
              { valor: 'cnpj', rotulo: 'Empresa (CNPJ)' },
              { valor: 'cpf', rotulo: 'Pessoa física (CPF)' },
            ]}
            valor={pessoa}
            aoEscolher={(p) => {
              setPessoa(p);
              setForm((f) => ({ ...f, documento: '' }));
            }}
          />
          {pessoa === 'cnpj' ? (
            <>
              <Campo
                rotulo="CNPJ (opcional)"
                placeholder="Deixe vazio para usar o CNPJ do cadastro"
                keyboardType="number-pad"
                value={form.documento}
                onChangeText={(t) => campo('documento')(mascaraCnpj(t))}
              />
              <ThemedText type="smallBold">Tipo de empresa</ThemedText>
              <Pilulas
                opcoes={[
                  { valor: 'MEI', rotulo: 'MEI' },
                  { valor: 'LIMITED', rotulo: 'Limitada (LTDA)' },
                  { valor: 'INDIVIDUAL', rotulo: 'Individual (EI)' },
                  { valor: 'ASSOCIATION', rotulo: 'Associação' },
                ]}
                valor={tipoEmpresa}
                aoEscolher={setTipoEmpresa}
              />
            </>
          ) : (
            <>
              <Campo
                rotulo="CPF"
                placeholder="000.000.000-00"
                keyboardType="number-pad"
                value={form.documento}
                onChangeText={(t) => campo('documento')(mascaraCpf(t))}
              />
              <Campo
                rotulo="Data de nascimento"
                placeholder="DD/MM/AAAA"
                keyboardType="number-pad"
                value={form.nascimento}
                onChangeText={(t) => campo('nascimento')(mascaraData(t))}
              />
            </>
          )}
          <Campo
            rotulo="E-mail"
            placeholder="financeiro@restaurante.com.br"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            value={form.email}
            onChangeText={campo('email')}
            dica="O Asaas manda para este e-mail o convite para ativar a conta."
          />
          <Campo
            rotulo="Faturamento mensal aproximado (R$)"
            placeholder="Ex.: 30.000,00"
            keyboardType="decimal-pad"
            value={form.faturamento}
            onChangeText={campo('faturamento')}
          />
          <Campo
            rotulo="CEP"
            placeholder="00000-000"
            keyboardType="number-pad"
            value={form.cep}
            onChangeText={(t) => campo('cep')(mascaraCep(t))}
          />
          <Campo rotulo="Rua" value={form.endereco} onChangeText={campo('endereco')} />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Número" value={form.numero} onChangeText={campo('numero')} />
            </View>
            <View style={{ flex: 2 }}>
              <Campo rotulo="Complemento (opcional)" value={form.complemento} onChangeText={campo('complemento')} />
            </View>
          </View>
          <Campo rotulo="Bairro" value={form.bairro} onChangeText={campo('bairro')} />
          <Botao titulo="Abrir conta de recebimento" carregando={ocupado} desativado={!completo} onPress={abrirConta} />
          <Botao titulo="Já tenho conta no Asaas" variante="secundario" onPress={() => setJaTenhoConta(true)} />
        </Cartao>
      )}
      <Erro mensagem={erro} />
    </Tela>
  );
}
