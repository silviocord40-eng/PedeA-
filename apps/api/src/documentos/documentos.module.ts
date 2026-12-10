import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import {
  BaixarDocumentoController,
  MeusDocumentosController,
} from './documentos.controller.js';
import { DocumentosService } from './documentos.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [MeusDocumentosController, BaixarDocumentoController],
  providers: [DocumentosService],
})
export class DocumentosModule {}
