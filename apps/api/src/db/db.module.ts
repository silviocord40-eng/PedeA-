import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';
import { conectar, DB, type ConexaoDb } from './db.js';

const CONEXAO = Symbol('CONEXAO');

@Global()
@Module({
  providers: [
    {
      provide: CONEXAO,
      inject: [CONFIG],
      useFactory: (config: Config) => conectar(config.databaseUrl),
    },
    {
      provide: DB,
      inject: [CONEXAO],
      useFactory: (conexao: ConexaoDb) => conexao.db,
    },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(CONEXAO) private readonly conexao: ConexaoDb) {}

  async onApplicationShutdown() {
    await this.conexao.fechar();
  }
}
