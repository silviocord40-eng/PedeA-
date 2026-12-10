import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { DB, type Db } from '../db/db.js';
import { pedidos, usuarios } from '../db/schema.js';

/** Pedidos que viraram venda (o que entra no total gasto pelo cliente). */
const VENDAS = ['pago', 'recebido', 'aceito', 'em_preparo', 'pronto', 'em_rota', 'entregue'] as const;

/** Clientes do restaurante: quem já fez pedido de delivery ou retirada pelo link. */
@Injectable()
export class ClientesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async listar(restauranteId: string, busca?: string) {
    const linhas = await this.db
      .select({
        clienteId: pedidos.clienteId,
        status: pedidos.status,
        totalCentavos: pedidos.totalCentavos,
        criadoEm: pedidos.criadoEm,
      })
      .from(pedidos)
      .where(and(eq(pedidos.restauranteId, restauranteId), isNotNull(pedidos.clienteId)))
      .orderBy(desc(pedidos.criadoEm));
    const ids = [...new Set(linhas.map((l) => l.clienteId!))];
    const contas = ids.length
      ? await this.db
          .select({
            id: usuarios.id,
            nome: usuarios.nome,
            telefone: usuarios.telefone,
            endereco: usuarios.endereco,
            complemento: usuarios.complemento,
            latitude: usuarios.latitude,
            longitude: usuarios.longitude,
            desde: usuarios.criadoEm,
          })
          .from(usuarios)
          .where(inArray(usuarios.id, ids))
      : [];
    const clientes = ids
      .map((id) => {
        const conta = contas.find((c) => c.id === id)!;
        const dele = linhas.filter((l) => l.clienteId === id);
        const vendas = dele.filter((l) => (VENDAS as readonly string[]).includes(l.status));
        return {
          ...conta,
          pedidos: vendas.length,
          gastoCentavos: vendas.reduce((t, l) => t + l.totalCentavos, 0),
          // A lista vem do pedido mais novo para o mais antigo.
          ultimoPedidoEm: dele[0]!.criadoEm,
          primeiroPedidoEm: dele.at(-1)!.criadoEm,
        };
      })
      .filter((c) => !!c.id);
    const termo = normalizar(busca ?? '');
    const digitos = termo.replace(/\D/g, '');
    const filtrados = termo
      ? clientes.filter(
          (c) => normalizar(c.nome).includes(termo) || (digitos.length >= 3 && c.telefone.includes(digitos)),
        )
      : clientes;
    return { total: clientes.length, clientes: filtrados };
  }
}

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
