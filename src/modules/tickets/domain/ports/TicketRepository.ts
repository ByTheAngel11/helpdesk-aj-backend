export type CreateTicketInput = {
  customerId: string;
  categoryId: string;
  title: string;
  description: string;
  orderId?: string;
  actorUserId?: string;
};

export type FindDuplicateTicketsInput = {
  customerId: string;
  categoryId: string;
  orderId?: string;
};

export type DuplicateTicket = {
  id: string;
  code: string;
  title: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  createdAt: Date;
};

export interface TicketRepository {
  create(input: CreateTicketInput): Promise<unknown>;
  listCategories(): Promise<unknown>;
  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<unknown>;
  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<unknown | null>;
  findDuplicates(
    input: FindDuplicateTicketsInput
  ): Promise<DuplicateTicket[]>;
}
