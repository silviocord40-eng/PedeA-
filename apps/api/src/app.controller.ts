import { Controller, Get } from '@nestjs/common';
import { AppService, type StatusApi } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  status(): StatusApi {
    return this.appService.status();
  }
}
