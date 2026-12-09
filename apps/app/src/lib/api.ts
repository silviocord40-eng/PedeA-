/** Endereço da API. Em desenvolvimento no celular, use o IP do computador (ex.: http://192.168.0.10:3000). */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroApi';
  }
}

interface Opcoes {
  metodo?: 'GET' | 'POST';
  corpo?: unknown;
  token?: string | null;
}

export async function api<T>(caminho: string, { metodo = 'GET', corpo, token }: Opcoes = {}): Promise<T> {
  let resposta: Response;
  try {
    resposta = await fetch(`${API_URL}${caminho}`, {
      method: metodo,
      headers: {
        ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Verifique sua internet.');
  }

  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const mensagem = typeof dados?.message === 'string' ? dados.message : 'Algo deu errado. Tente de novo.';
    throw new ErroApi(resposta.status, mensagem);
  }
  return dados as T;
}

export type Papel = 'cliente' | 'restaurante' | 'entregador' | 'admin';

export interface Usuario {
  id: string;
  nome: string;
  telefone: string;
  papel: Papel;
}

export type StatusAssinatura = 'aguardando_aprovacao' | 'teste' | 'ativa' | 'carencia' | 'bloqueada';

export interface MeuRestaurante {
  id: string;
  nome: string;
  cnpj: string;
  telefone: string;
  enderecoTexto: string;
  situacao: 'pendente' | 'aprovado' | 'recusado';
  assinatura: {
    status: StatusAssinatura;
    precoMensal: string;
    fimDoTeste?: string;
    diasRestantesDeTeste?: number;
  };
}
