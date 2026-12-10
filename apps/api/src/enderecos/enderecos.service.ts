import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';

export interface Sugestao {
  id: string;
  principal: string;
  secundario: string;
}

export interface EnderecoNoMapa {
  endereco: string;
  latitude: number;
  longitude: number;
}

const PLACES = 'https://places.googleapis.com/v1';
const GEOCODE = 'https://maps.googleapis.com/maps/api/geocode/json';

/**
 * Busca de endereço com o Google Maps (Places API New e Geocoding API).
 * A chave fica só no servidor; sem chave, o app deixa o cliente digitar o endereço.
 */
@Injectable()
export class EnderecosService {
  private readonly logger = new Logger(EnderecosService.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  get disponivel(): boolean {
    return !!this.config.googleMapsApiKey;
  }

  /** Sugestões enquanto o cliente digita. `cidade` ajuda o Google a priorizar a cidade da loja. */
  async sugestoes(texto: string, sessao: string, cidade?: string): Promise<Sugestao[]> {
    const chave = this.chave();
    const input = cidade && !texto.toLowerCase().includes(cidade.toLowerCase()) ? `${texto}, ${cidade}` : texto;
    const r = await this.chamar(`${PLACES}/places:autocomplete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': chave },
      body: JSON.stringify({ input, sessionToken: sessao, languageCode: 'pt-BR', includedRegionCodes: ['br'] }),
    });
    const lista = (r.suggestions ?? []) as {
      placePrediction?: {
        placeId: string;
        text?: { text: string };
        structuredFormat?: { mainText?: { text: string }; secondaryText?: { text: string } };
      };
    }[];
    return lista
      .map((s) => s.placePrediction)
      .filter((p): p is NonNullable<typeof p> => !!p?.placeId)
      .map((p) => ({
        id: p.placeId,
        principal: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
        secundario: p.structuredFormat?.secondaryText?.text ?? '',
      }));
  }

  /** Endereço completo e ponto exato da sugestão escolhida (fecha a sessão de cobrança do Google). */
  async detalhe(id: string, sessao: string): Promise<EnderecoNoMapa> {
    if (!/^[\w-]{10,300}$/.test(id)) throw new BadRequestException('Endereço inválido.');
    const chave = this.chave();
    const r = await this.chamar(
      `${PLACES}/places/${encodeURIComponent(id)}?languageCode=pt-BR&sessionToken=${encodeURIComponent(sessao)}`,
      { headers: { 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': 'formattedAddress,location' } },
    );
    if (!r.formattedAddress || !r.location) throw new BadRequestException('Não achamos esse endereço. Tente outro.');
    return {
      endereco: semPais(r.formattedAddress),
      latitude: r.location.latitude,
      longitude: r.location.longitude,
    };
  }

  /** Endereço de um ponto (botão "Usar minha localização"). Sem chave, devolve null. */
  async reverso(latitude: number, longitude: number): Promise<string | null> {
    if (!this.disponivel) return null;
    const r = await this.chamar(
      `${GEOCODE}?latlng=${latitude},${longitude}&language=pt-BR&result_type=street_address|premise&key=${this.chave()}`,
      {},
    );
    const primeiro = r.results?.[0]?.formatted_address as string | undefined;
    return primeiro ? semPais(primeiro) : null;
  }

  /** Ponto no mapa de um endereço digitado (para medir a distância da entrega). Sem chave ou sem achar, null. */
  async pontoDoEndereco(endereco: string): Promise<{ latitude: number; longitude: number } | null> {
    if (!this.disponivel) return null;
    try {
      const r = await this.chamar(
        `${GEOCODE}?address=${encodeURIComponent(endereco)}&region=br&language=pt-BR&key=${this.chave()}`,
        {},
      );
      const local = r.results?.[0]?.geometry?.location as { lat: number; lng: number } | undefined;
      return local ? { latitude: local.lat, longitude: local.lng } : null;
    } catch {
      return null;
    }
  }

  private chave(): string {
    if (!this.config.googleMapsApiKey) {
      throw new ServiceUnavailableException('A busca de endereços do Google Maps não está ligada.');
    }
    return this.config.googleMapsApiKey;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private async chamar(url: string, init: RequestInit): Promise<any> {
    let resposta: Response;
    try {
      resposta = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
    } catch (e) {
      this.logger.warn(`Google Maps não respondeu: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Não foi possível buscar o endereço agora. Digite o endereço.');
    }
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok || (corpo.status && !['OK', 'ZERO_RESULTS'].includes(corpo.status))) {
      this.logger.warn(`Google Maps respondeu ${resposta.status}: ${JSON.stringify(corpo).slice(0, 300)}`);
      throw new ServiceUnavailableException('Não foi possível buscar o endereço agora. Digite o endereço.');
    }
    return corpo;
  }
}

/** "Rua X, 10 - Centro, Vitória - ES, 29000-000, Brasil" → sem o ", Brasil" do fim. */
function semPais(endereco: string): string {
  return endereco.replace(/,\s*(Brasil|Brazil)$/i, '');
}
