import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CardapioModule } from '../cardapio/cardapio.module.js';
import { ComandasModule } from '../comandas/comandas.module.js';
import { FiscalModule } from '../fiscal/fiscal.module.js';
import { FidelidadeModule } from '../fidelidade/fidelidade.module.js';
import { EnderecosModule } from '../enderecos/enderecos.module.js';
import { FuncionariosModule } from '../funcionarios/funcionarios.module.js';
import { EntregadoresModule } from '../entregadores/entregadores.module.js';
import { NotificacoesModule } from '../notificacoes/notificacoes.module.js';
import { PagamentosModule } from '../pagamentos/pagamentos.module.js';
import {
  ClientePedidosController,
  EntregadorController,
  MesaPublicaController,
  PagamentosController,
  RestaurantePedidosController,
} from './pedidos.controller.js';
import { ConferenciaPagamentos } from './conferencia-pagamentos.js';
import { PedidosService } from './pedidos.service.js';

@Module({
  imports: [
    AuthModule,
    CardapioModule,
    ComandasModule,
    EnderecosModule,
    FidelidadeModule,
    FiscalModule,
    EntregadoresModule,
    FuncionariosModule,
    NotificacoesModule,
    PagamentosModule,
  ],
  controllers: [ClientePedidosController, EntregadorController, RestaurantePedidosController, MesaPublicaController, PagamentosController],
  providers: [PedidosService, ConferenciaPagamentos],
})
export class PedidosModule {}
