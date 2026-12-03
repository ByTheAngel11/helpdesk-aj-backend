import type { CreateTicketInput, TicketRepository } from '../../domain/ports/TicketRepository';

export class TicketUseCases {
  constructor(private readonly repository: TicketRepository) {}
  create(input: CreateTicketInput) { return this.repository.create(input); }
  listCategories() { return this.repository.listCategories(); }
  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') { return this.repository.list(userId, role); }
  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') {
    return this.repository.get(id, userId, role);
  }
}
