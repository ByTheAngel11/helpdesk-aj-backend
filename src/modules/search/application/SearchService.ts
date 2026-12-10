import type { SearchEnginePort, SearchAccessRepository, SearchTicketActor } from '../domain/ports/SearchPorts';
import { SEARCH_INDICES, SearchError } from '../domain/ports/SearchPorts';

export class SearchService {
  constructor(
    private readonly engine: SearchEnginePort,
    private readonly access: SearchAccessRepository
  ) {}

  async search(query: string, actor: SearchTicketActor) {
    const normalized = query.trim();
    if (normalized.length < 2 || normalized.length > 200) {
      throw new SearchError(400, 'La búsqueda debe contener entre 2 y 200 caracteres');
    }

    try {
      const [ticketIds, articleIds, conversationIds] = await Promise.all([
        this.engine.searchIds(SEARCH_INDICES.tickets, normalized),
        this.engine.searchIds(SEARCH_INDICES.knowledge, normalized),
        this.engine.searchIds(SEARCH_INDICES.conversations, normalized)
      ]);

      const [tickets, articles, conversations] = await Promise.all([
        this.access.findAuthorizedTickets(ticketIds, actor),
        this.access.findActiveKnowledge(articleIds),
        this.access.findAuthorizedConversations(conversationIds, actor, normalized)
      ]);

      return { tickets, articles, conversations };
    } catch {
      throw new SearchError(503, 'El servicio de búsqueda no está disponible');
    }
  }
}
