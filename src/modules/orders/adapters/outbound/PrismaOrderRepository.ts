import { prisma } from '../../../../infrastructure/database/prisma';
import type { OrderActor, OrderRepository } from '../../domain/ports/OrderRepository';

const productSelect = {
  id: true,
  name: true,
  description: true,
  displayPrice: true,
  imagePath: true
} as const;

const orderSelect = {
  id: true,
  code: true,
  simulatedStatus: true,
  createdAt: true,
  items: {
    select: {
      id: true,
      quantity: true,
      unitPrice: true,
      product: { select: productSelect }
    }
  }
} as const;

function ownerWhere(actor: OrderActor) {
  return actor.role === 'CUSTOMER'
    ? { customerUserId: actor.id }
    : { customer: { email: { equals: actor.email, mode: 'insensitive' as const } } };
}

export class PrismaOrderRepository implements OrderRepository {
  listProducts() {
    return prisma.product.findMany({
      where: { isActive: true },
      select: productSelect,
      orderBy: { name: 'asc' }
    });
  }

  listForActor(actor: OrderActor) {
    return prisma.order.findMany({
      where: ownerWhere(actor),
      select: orderSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
    });
  }

  findByCodeForActor(code: string, actor: OrderActor) {
    return prisma.order.findFirst({
      where: { code: code.trim().toUpperCase(), ...ownerWhere(actor) },
      select: orderSelect
    });
  }
}
