import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ImagensController } from './imagens.controller.js';
import { ImagensService } from './imagens.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ImagensController],
  providers: [ImagensService],
})
export class ImagensModule {}
