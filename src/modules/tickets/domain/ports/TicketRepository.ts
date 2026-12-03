export type CreateTicketInput = {
  customerId: string;
  categoryId: string;
  title: string;
  description: string;
  orderId?: string;
};

export interface TicketRepository {
  create(input: CreateTicketInput): Promise<unknown>;
  listCategories(): Promise<unknown>;
  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<unknown>;
  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<unknown | null>;
}
