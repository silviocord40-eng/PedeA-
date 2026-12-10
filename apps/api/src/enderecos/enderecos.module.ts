import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EnderecosController } from './enderecos.controller.js';
import { EnderecosService } from './enderecos.service.js';

@Module({
  imports: [AuthModule],
  controllers: [EnderecosController],
  providers: [EnderecosService],
  exports: [EnderecosService],
})
export class EnderecosModule {}
