import { Injectable, Logger } from '@nestjs/common';

/** Envia SMS. A implementação real (Twilio, Zenvia etc.) entra quando o provedor for escolhido. */
export abstract class EnviadorSms {
  abstract enviar(telefone: string, mensagem: string): Promise<void>;
}

/** Em desenvolvimento, só mostra a mensagem no terminal da API. */
@Injectable()
export class EnviadorSmsConsole extends EnviadorSms {
  private readonly logger = new Logger('SMS');

  async enviar(telefone: string, mensagem: string): Promise<void> {
    this.logger.log(`Para ${telefone}: ${mensagem}`);
  }
}
