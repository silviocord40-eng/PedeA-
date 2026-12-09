import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { FuncionariosController } from './funcionarios.controller.js';
import { FuncionariosService } from './funcionarios.service.js';

@Module({
  imports: [AuthModule, CardapioModule],
  controllers: [FuncionariosController],
  providers: [FuncionariosService],
  exports: [FuncionariosService],
})
export class FuncionariosModule {}
