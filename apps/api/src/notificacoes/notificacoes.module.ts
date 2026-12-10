import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CONFIG, type Config } from '../config.js';
import { EnviadorPush, EnviadorPushConsole, EnviadorPushExpo } from './enviador-push.js';
import { AvisosPedidos } from './avisos-pedidos.js';
import { NotificacoesController } from './notificacoes.controller.js';
import { NotificacoesService } from './notificacoes.service.js';

@Module({
  imports: [AuthModule],
  controllers: [NotificacoesController],
  providers: [
    NotificacoesService,
    AvisosPedidos,
    {
      provide: EnviadorPush,
      inject: [CONFIG],
      useFactory: (config: Config) =>
        config.push === 'expo' ? new EnviadorPushExpo(config.expoAccessToken) : new EnviadorPushConsole(),
    },
  ],
  exports: [NotificacoesService, AvisosPedidos],
})
export class NotificacoesModule {}
