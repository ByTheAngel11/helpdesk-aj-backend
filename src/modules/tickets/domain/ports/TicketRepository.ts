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

export type TicketView = {
  id: string;
  code: string;
  title: string;
  description: string;
  status: DuplicateTicket['status'];
  priority: DuplicateTicket['priority'];
  createdAt: Date;
  updatedAt: Date;
  assignedAgentId: string | null;
  orderId: string | null;
  category: {
    id: string;
    name: string;
  };
  conversation: {
    id: string;
    userId: string | null;
    attentionState: 'BOT' | 'WAITING_AGENT' | 'HUMAN' | 'FINISHED';
  } | null;
  resolutionText: string | null;
  resolvedAt: Date | null;
};

export type EscalateTicketInput = Omit<CreateTicketInput, 'actorUserId'> & {
  conversationId: string;
};

export type EscalationResult = {
  ticket: TicketView;
  created: boolean;
  matches: DuplicateTicket[];
};

export type TicketCategoryView = {
  id: string;
  name: string;
  requiresOrder: boolean;
  defaultPriority: DuplicateTicket['priority'];
};

export interface TicketRepository {
  create(input: CreateTicketInput): Promise<TicketView>;
  escalate(input: EscalateTicketInput): Promise<EscalationResult>;
  listCategories(): Promise<TicketCategoryView[]>;
  list(userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<TicketView[]>;
  get(id: string, userId: string, role: 'ADMIN' | 'AGENT' | 'CUSTOMER'): Promise<TicketView | null>;
  findDuplicates(input: FindDuplicateTicketsInput): Promise<DuplicateTicket[]>;
}
