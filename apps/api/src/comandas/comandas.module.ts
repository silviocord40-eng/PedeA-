import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { FiscalController } from '../fiscal/fiscal.controller.js';
import { FiscalModule } from '../fiscal/fiscal.module.js';
import { CaixaService } from './caixa.service.js';
import { CaixaController, ComandasController } from './comandas.controller.js';
import { ComandasService } from './comandas.service.js';

@Module({
  imports: [AuthModule, CardapioModule, FiscalModule],
  controllers: [ComandasController, CaixaController, FiscalController],
  providers: [ComandasService, CaixaService],
  exports: [ComandasService],
})
export class ComandasModule {}
