import { z } from 'zod';

import type { OrderService } from '../../orders/application/OrderService';
import type { OrderActor } from '../../orders/domain/ports/OrderRepository';

const orderSchema = z.object({
  code: z.string(),
  simulatedStatus: z.string(),
  createdAt: z.date(),
  items: z.array(z.object({
    quantity: z.number(),
    product: z.object({
      name: z.string()
    })
  }))
});

type BotOrder = z.infer<typeof orderSchema>;

export interface BotOrderResult {
  message: string;
  selectedOrderCode: string | null;
  awaitingOrderSelection: boolean;
}

export class BotOrderService {
  constructor(
    private readonly orders: OrderService
  ) {}

  async list(actor: OrderActor): Promise<BotOrderResult> {
    if (!this.canConsultOrders(actor)) {
      return this.verificationRequired();
    }

    const orders = await this.getOrders(actor);

    if (orders.length === 0) {
      return {
        message:
          'No encontré pedidos asociados a tu cuenta. ¿Necesitas atención de un agente?',
        selectedOrderCode: null,
        awaitingOrderSelection: false
      };
    }

    if (orders.length === 1) {
      return this.describe(orders[0]);
    }

    const options = orders.map((order, index) => {
      const products = order.items.map(
        item => `${item.product.name} (x${item.quantity})`
      ).join(', ');

      return `${index + 1}. ${order.code}: ${products} — ${order.simulatedStatus}`;
    });

    return {
      message: [
        'Encontré los siguientes pedidos asociados a tu cuenta:',
        ...options,
        'Escribe el código o número de la opción que deseas consultar.'
      ].join('\n\n'),
      selectedOrderCode: null,
      awaitingOrderSelection: true
    };
  }

  async select(
    actor: OrderActor,
    value: string
  ): Promise<BotOrderResult> {
    if (!this.canConsultOrders(actor)) {
      return this.verificationRequired();
    }

    const orders = await this.getOrders(actor);
    const selection = value.trim().toUpperCase();

    const order = orders.find(
      item => item.code.toUpperCase() === selection
    );

    // Utilizar el código para identificar de forma
    // inequívoca el pedido seleccionado.
    if (order) {
      return this.describe(order);
    }

    return {
      message:
        'No encontré ese código entre tus pedidos autorizados. Escribe el código completo del pedido o solicita atención humana.',
      selectedOrderCode: null,
      awaitingOrderSelection: true
    };
  }

  private async getOrders(
    actor: OrderActor
  ): Promise<BotOrder[]> {
    return z.array(orderSchema).parse(
      await this.orders.list(actor)
    );
  }

  private canConsultOrders(actor: OrderActor): boolean {
    return actor.role === 'CUSTOMER' ||
      (actor.verified && Boolean(actor.email));
  }

  private verificationRequired(): BotOrderResult {
    return {
      message:
        'Para consultar tus pedidos, primero debes verificar tu correo electrónico. Después puedes solicitar nuevamente la consulta.',
      selectedOrderCode: null,
      awaitingOrderSelection: false
    };
  }

  private describe(order: BotOrder): BotOrderResult {
    const products = order.items.map(
      item => `• ${item.product.name} (x${item.quantity})`
    ).join('\n');

    return {
      message: [
        `Pedido: ${order.code}`,
        `Estado: ${order.simulatedStatus}`,
        `Fecha: ${order.createdAt.toLocaleDateString('es-MX', {
          timeZone: 'America/Mexico_City'
        })}`,
        `Productos:\n${products}`,
        '¿Esta información resolvió tu consulta?'
      ].join('\n\n'),
      selectedOrderCode: order.code,
      awaitingOrderSelection: false
    };
  }
}