import { Module } from '@nestjs/common';
import { AtalhoController } from './atalho.controller.js';
import { AtalhoService } from './atalho.service.js';

@Module({
  controllers: [AtalhoController],
  providers: [AtalhoService],
})
export class AtalhoModule {}
