import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { AtalhoModule } from './atalho/atalho.module.js';
import { CardapioModule } from './cardapio/cardapio.module.js';
import { ClientesModule } from './clientes/clientes.module.js';
import { ComandasModule } from './comandas/comandas.module.js';
import { ConfigModule } from './config.module.js';
import { DespesasModule } from './despesas/despesas.module.js';
import { DocumentosModule } from './documentos/documentos.module.js';
import { DbModule } from './db/db.module.js';
import { EnderecosModule } from './enderecos/enderecos.module.js';
import { EntregadoresModule } from './entregadores/entregadores.module.js';
import { FuncionariosModule } from './funcionarios/funcionarios.module.js';
import { ImagensModule } from './imagens/imagens.module.js';
import { MetricasModule } from './metricas/metricas.module.js';
import { NotificacoesModule } from './notificacoes/notificacoes.module.js';
import { FidelidadeModule } from './fidelidade/fidelidade.module.js';
import { PedidosModule } from './pedidos/pedidos.module.js';
import { RestaurantesModule } from './restaurantes/restaurantes.module.js';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    AuthModule,
    RestaurantesModule,
    CardapioModule,
    EntregadoresModule,
    FidelidadeModule,
    PedidosModule,
    MetricasModule,
    NotificacoesModule,
    AdminModule,
    ImagensModule,
    FuncionariosModule,
    AtalhoModule,
    EnderecosModule,
    ClientesModule,
    ComandasModule,
    DespesasModule,
    DocumentosModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
