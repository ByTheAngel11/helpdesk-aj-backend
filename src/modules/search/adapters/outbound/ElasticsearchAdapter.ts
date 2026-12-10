import { SEARCH_INDICES, type SearchEnginePort } from '../../domain/ports/SearchPorts';

const TICKET_INDEX = SEARCH_INDICES.tickets;
const KNOWLEDGE_INDEX = SEARCH_INDICES.knowledge;
const CONVERSATION_INDEX = SEARCH_INDICES.conversations;

export class ElasticsearchAdapter implements SearchEnginePort {
  private readonly baseUrl = (process.env.ELASTICSEARCH_URL || 'http://localhost:9200').replace(/\/+$/, '');

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (process.env.ELASTICSEARCH_API_KEY) {
      headers.authorization = `ApiKey ${process.env.ELASTICSEARCH_API_KEY}`;
    }
    return headers;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { ...this.headers(), ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(8000)
    });
    return response;
  }

  async ensureIndices(): Promise<void> {
    const definitions = [
      {
        name: TICKET_INDEX,
        body: {
          mappings: {
            properties: {
              code: { type: 'keyword' },
              title: { type: 'text' },
              description: { type: 'text' },
              resolutionText: { type: 'text' },
              ownerUserId: { type: 'keyword' },
              ownerGuestSessionId: { type: 'keyword' },
              assignedAgentId: { type: 'keyword' },
              status: { type: 'keyword' }
            }
          }
        }
      },
      {
        name: KNOWLEDGE_INDEX,
        body: {
          mappings: {
            properties: {
              title: { type: 'text' },
              content: { type: 'text' },
              updatedAt: { type: 'date' }
            }
          }
        }
      },
      {
        name: CONVERSATION_INDEX,
        body: {
          mappings: {
            properties: {
              ticketId: { type: 'keyword' },
              ownerUserId: { type: 'keyword' },
              ownerGuestSessionId: { type: 'keyword' },
              assignedAgentId: { type: 'keyword' },
              text: { type: 'text' }
            }
          }
        }
      }
    ];

    for (const definition of definitions) {
      const head = await this.request(`/${definition.name}`, { method: 'HEAD' });
      if (head.status === 404) {
        const created = await this.request(`/${definition.name}`, {
          method: 'PUT',
          body: JSON.stringify(definition.body)
        });
        if (!created.ok) throw new Error(`No se pudo crear el índice ${definition.name}`);
      } else if (!head.ok) {
        throw new Error(`No se pudo consultar el índice ${definition.name}`);
      }
    }
  }


  async rebuildIndices(): Promise<void> {
    for (const index of [TICKET_INDEX, KNOWLEDGE_INDEX, CONVERSATION_INDEX]) {
      const response = await this.request(`/${index}`, { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        throw new Error(`No se pudo reiniciar el índice ${index}`);
      }
    }
    await this.ensureIndices();
  }

  async indexDocument(index: string, id: string, document: Record<string, unknown>): Promise<void> {
    const response = await this.request(`/${index}/_doc/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(document)
    });
    if (!response.ok) throw new Error(`Elasticsearch rechazó la indexación (${response.status})`);
  }

  async deleteDocument(index: string, id: string): Promise<void> {
    const response = await this.request(`/${index}/_doc/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Elasticsearch rechazó la eliminación (${response.status})`);
    }
  }

  async searchIds(index: string, query: string, size = 20): Promise<string[]> {
    const response = await this.request(`/${index}/_search`, {
      method: 'POST',
      body: JSON.stringify({
        size,
        _source: false,
        query: {
          multi_match: {
            query,
            fields: ['title^3', 'content', 'description', 'resolutionText', 'code', 'text']
          }
        }
      })
    });
    if (!response.ok) throw new Error(`La búsqueda no está disponible (${response.status})`);

    const result = await response.json() as {
      hits?: { hits?: Array<{ _id?: string }> };
    };
    return (result.hits?.hits ?? [])
      .map(hit => hit._id)
      .filter((id): id is string => typeof id === 'string');
  }
}
