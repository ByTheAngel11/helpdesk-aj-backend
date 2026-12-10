export type OrderActor =
  | { id: string; role: 'CUSTOMER' }
  | { id: string; role: 'GUEST'; email: string; verified: boolean };

export interface OrderRepository {
  listProducts(): Promise<unknown[]>;
  listForActor(actor: OrderActor): Promise<unknown[]>;
  findByCodeForActor(code: string, actor: OrderActor): Promise<unknown | null>;
}

export class OrderError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'OrderError';
  }
}
