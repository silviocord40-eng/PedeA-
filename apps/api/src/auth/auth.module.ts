import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AutenticadoGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { EnviadorSms, EnviadorSmsConsole } from './enviador-sms.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    AutenticadoGuard,
    { provide: EnviadorSms, useClass: EnviadorSmsConsole },
  ],
  exports: [AutenticadoGuard],
})
export class AuthModule {}
