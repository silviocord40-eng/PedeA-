import { Module } from '@nestjs/common';
import { FiscalService } from './fiscal.service.js';
import { FocusNfe, HttpFocusNfe } from './focus-nfe.js';

/** As rotas ficam em ComandasModule, que já tem o acesso do painel; aqui, só a emissão. */
@Module({
  providers: [HttpFocusNfe, FocusNfe, FiscalService],
  exports: [FiscalService],
})
export class FiscalModule {}
