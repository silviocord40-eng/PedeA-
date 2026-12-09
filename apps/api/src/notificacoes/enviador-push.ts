import { Injectable, Logger } from '@nestjs/common';

export interface MensagemPush {
  titulo: string;
  corpo: string;
  /** Dados para o app abrir a tela certa ao tocar na notificação. */
  dados?: Record<string, string>;
}

/** Envia notificações push para os celulares. */
export abstract class EnviadorPush {
  abstract enviar(tokens: string[], mensagem: MensagemPush): Promise<void>;
}

/** Em desenvolvimento, só mostra a notificação no terminal da API. */
@Injectable()
export class EnviadorPushConsole extends EnviadorPush {
  private readonly logger = new Logger('Push');
  async enviar(tokens: string[], m: MensagemPush) {
    this.logger.log(`Para ${tokens.length} celular(es): ${m.titulo} · ${m.corpo}`);
  }
}

/**
 * Envia pelo serviço de push do Expo, que entrega no Android (FCM) e no iPhone (APNs).
 * https://docs.expo.dev/push-notifications/sending-notifications/
 */
@Injectable()
export class EnviadorPushExpo extends EnviadorPush {
  private readonly logger = new Logger('Push');
  constructor(private readonly accessToken?: string) {
    super();
  }

  async enviar(tokens: string[], m: MensagemPush) {
    // O Expo aceita até 100 mensagens por chamada.
    for (let i = 0; i < tokens.length; i += 100) {
      const lote = tokens.slice(i, i + 100).map((to) => ({
        to,
        title: m.titulo,
        body: m.corpo,
        data: m.dados ?? {},
        sound: 'default',
        priority: 'high',
        channelId: 'pedidos',
      }));
      const resposta = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          ...(this.accessToken ? { authorization: `Bearer ${this.accessToken}` } : {}),
        },
        body: JSON.stringify(lote),
      });
      if (!resposta.ok) this.logger.warn(`Expo push respondeu ${resposta.status}: ${await resposta.text()}`);
    }
  }
}
