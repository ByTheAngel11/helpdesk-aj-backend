import type { OrderActor, OrderRepository } from '../domain/ports/OrderRepository';
import { OrderError } from '../domain/ports/OrderRepository';

export class OrderService {
  constructor(private readonly repository: OrderRepository) {}

  listProducts() {
    return this.repository.listProducts();
  }

  list(actor: OrderActor) {
    this.validateActor(actor);
    return this.repository.listForActor(actor);
  }

  async getByCode(code: string, actor: OrderActor) {
    this.validateActor(actor);
    const order = await this.repository.findByCodeForActor(code, actor);
    if (!order) throw new OrderError(404, 'Pedido no encontrado');
    return order;
  }

  private validateActor(actor: OrderActor): void {
    if (actor.role === 'GUEST' && (!actor.verified || !actor.email)) {
      throw new OrderError(403, 'Verifica tu correo para consultar pedidos');
    }
  }
}
