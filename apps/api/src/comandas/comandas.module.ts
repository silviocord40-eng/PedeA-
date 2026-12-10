import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { ComandasController } from './comandas.controller.js';
import { ComandasService } from './comandas.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [ComandasController],
  providers: [ComandasService],
  exports: [ComandasService],
})
export class ComandasModule {}
