import type {
  CreateTicketInput,
  DuplicateTicket,
  EscalateTicketInput,
  FindDuplicateTicketsInput,
  TicketRepository
} from '../../domain/ports/TicketRepository';

function duplicateWarning(matches: DuplicateTicket[]) {
  const hasDuplicates = matches.length > 0;
  return {
    hasDuplicates,
    warning: hasDuplicates
      ? 'Existen tickets activos similares a tu solicitud'
      : null,
    matches
  };
}

export class TicketUseCases {
  constructor(private readonly repository: TicketRepository) {}

  create(input: CreateTicketInput) {
    return this.repository.create(input);
  }

  listCategories() {
    return this.repository.listCategories();
  }

  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER' | 'GUEST') {
    return this.repository.list(userId, role);
  }

  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER' | 'GUEST') {
    return this.repository.get(id, userId, role);
  }

  async findDuplicates(input: FindDuplicateTicketsInput) {
    return duplicateWarning(await this.repository.findDuplicates(input));
  }

  async createManual(input: CreateTicketInput & { actorUserId: string }) {
    const duplicates = await this.findDuplicates({
      customerId: input.customerId,
      categoryId: input.categoryId,
      orderId: input.orderId
    });
    const ticket = await this.repository.create(input);
    return { ticket, duplicates };
  }

  async escalate(input: EscalateTicketInput) {
    const { ticket, created, matches } = await this.repository.escalate(input);
    return { ticket, created, duplicates: duplicateWarning(matches) };
  }
}
