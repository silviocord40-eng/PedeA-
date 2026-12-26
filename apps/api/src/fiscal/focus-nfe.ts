import { Injectable } from '@nestjs/common';

export type AmbienteFiscal = 'homologacao' | 'producao';

const ENDERECO: Record<AmbienteFiscal, string> = {
  homologacao: 'https://homologacao.focusnfe.com.br',
  producao: 'https://api.focusnfe.com.br',
};

/** O que a Focus NFe conta de uma nota (os campos que o PedeAí usa). */
export interface NotaFocus {
  status?: string;
  status_sefaz?: string;
  mensagem_sefaz?: string;
  chave_nfe?: string;
  numero?: string;
  serie?: string;
  caminho_danfe?: string;
}

/** A Focus NFe respondeu com erro. Sem internet ou fora do ar, o erro é outro (e tenta de novo). */
export class ErroFocus extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string | null,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

/** Por onde saem as chamadas à Focus NFe (trocado nos testes automáticos). */
@Injectable()
export class HttpFocusNfe {
  enviar(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
  }
}

/** Emissor de NFC-e. Cada chamada usa a chave da loja, que contrata a Focus NFe por conta própria. */
@Injectable()
export class FocusNfe {
  constructor(private readonly http: HttpFocusNfe) {}

  emitir(ambiente: AmbienteFiscal, chave: string, ref: string, nota: unknown) {
    return this.chamar(ambiente, chave, 'POST', `/v2/nfce?ref=${ref}`, nota);
  }

  /** null = a Focus NFe não conhece esta nota. */
  async consultar(ambiente: AmbienteFiscal, chave: string, ref: string): Promise<NotaFocus | null> {
    try {
      return await this.chamar(ambiente, chave, 'GET', `/v2/nfce/${ref}`);
    } catch (e) {
      if (e instanceof ErroFocus && e.status === 404) return null;
      throw e;
    }
  }

  cancelar(ambiente: AmbienteFiscal, chave: string, ref: string, justificativa: string) {
    return this.chamar(ambiente, chave, 'DELETE', `/v2/nfce/${ref}`, { justificativa });
  }

  url(ambiente: AmbienteFiscal, caminho: string): string {
    return new URL(caminho, ENDERECO[ambiente]).toString();
  }

  private async chamar(
    ambiente: AmbienteFiscal,
    chave: string,
    method: string,
    caminho: string,
    corpo?: unknown,
  ): Promise<NotaFocus> {
    const res = await this.http.enviar(`${ENDERECO[ambiente]}${caminho}`, {
      method,
      // A emissão espera a resposta da Sefaz.
      signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${chave}:`).toString('base64')}`,
        ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const texto = await res.text();
    let dados: Record<string, unknown> = {};
    try {
      dados = JSON.parse(texto) as Record<string, unknown>;
    } catch {
      // O 401 vem como texto puro.
    }
    if (!res.ok)
      throw new ErroFocus(
        res.status,
        typeof dados.codigo === 'string' ? dados.codigo : null,
        typeof dados.mensagem === 'string' ? dados.mensagem : `A Focus NFe respondeu ${res.status}.`,
      );
    return dados as NotaFocus;
  }
}
