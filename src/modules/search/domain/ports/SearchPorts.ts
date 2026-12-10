import type { ConversationActor } from '../../../conversations/domain/ports/ConversationRepository';

export const SEARCH_INDICES = {
  tickets: 'helpdesk-aj-tickets-v1',
  knowledge: 'helpdesk-aj-knowledge-v1',
  conversations: 'helpdesk-aj-conversations-v1'
} as const;

export class SearchError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'SearchError';
  }
}

export type SearchTicketActor = ConversationActor | { id: string; role: 'GUEST' };

export interface SearchEnginePort {
  ensureIndices(): Promise<void>;
  rebuildIndices(): Promise<void>;
  indexDocument(index: string, id: string, document: Record<string, unknown>): Promise<void>;
  deleteDocument(index: string, id: string): Promise<void>;
  searchIds(index: string, query: string, size?: number): Promise<string[]>;
}

export interface SearchIndexRepository {
  claimJob(): Promise<{ id: string; entityType: string; entityId: string; operation: 'UPSERT' | 'DELETE'; attempts: number } | null>;
  markProcessed(id: string): Promise<void>;
  markFailed(id: string, attempts: number): Promise<void>;
  loadTicketDocument(id: string): Promise<Record<string, unknown> | null>;
  loadKnowledgeDocument(id: string): Promise<Record<string, unknown> | null>;
  loadConversationDocument(id: string): Promise<Record<string, unknown> | null>;
  enqueueRebuildJobs(): Promise<number>;
}

export interface SearchAccessRepository {
  findAuthorizedTickets(ids: string[], actor: SearchTicketActor): Promise<unknown[]>;
  findActiveKnowledge(ids: string[]): Promise<unknown[]>;
  findAuthorizedConversations(ids: string[], actor: SearchTicketActor, query: string): Promise<unknown[]>;
}
