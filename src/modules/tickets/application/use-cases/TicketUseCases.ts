import type { CreateTicketInput, TicketRepository, FindDuplicateTicketsInput } from '../../domain/ports/TicketRepository';

export class TicketUseCases {
  constructor(private readonly repository: TicketRepository) {}
  create(input: CreateTicketInput) { return this.repository.create(input); }
  listCategories() { return this.repository.listCategories(); }
  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') { return this.repository.list(userId, role); }
  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER') {
    return this.repository.get(id, userId, role);
  }

  async findDuplicates(input: FindDuplicateTicketsInput) {
    const matches = await this.repository.findDuplicates(input);
    const hasDuplicates = matches.length > 0;

    return {
      hasDuplicates,
      warning: hasDuplicates
        ? 'Existen tickets activos similares a tu solicitud'
        : null,
      matches
    };
  }
}
