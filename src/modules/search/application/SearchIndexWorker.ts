import type { SearchEnginePort, SearchIndexRepository } from '../domain/ports/SearchPorts';
import { SEARCH_INDICES } from '../domain/ports/SearchPorts';

const INTERVAL_MS = 20_000;

export class SearchIndexWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly engine: SearchEnginePort,
    private readonly repository: SearchIndexRepository
  ) {}

  start(): void {
    if (this.timer) return;
    void this.execute();
    this.timer = setInterval(() => void this.execute(), INTERVAL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async execute(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.engine.ensureIndices();
      for (let count = 0; count < 20; count++) {
        const job = await this.repository.claimJob();
        if (!job) break;
        try {
          const index = job.entityType === 'TICKET'
            ? SEARCH_INDICES.tickets
            : job.entityType === 'KNOWLEDGE_ARTICLE'
              ? SEARCH_INDICES.knowledge
              : job.entityType === 'CONVERSATION'
                ? SEARCH_INDICES.conversations
                : null;
          if (!index) throw new Error('Tipo de entidad no indexable');

          if (job.operation === 'DELETE') {
            await this.engine.deleteDocument(index, job.entityId);
          } else {
            const document = job.entityType === 'TICKET'
              ? await this.repository.loadTicketDocument(job.entityId)
              : job.entityType === 'KNOWLEDGE_ARTICLE'
                ? await this.repository.loadKnowledgeDocument(job.entityId)
                : await this.repository.loadConversationDocument(job.entityId);
            if (document) await this.engine.indexDocument(index, job.entityId, document);
            else await this.engine.deleteDocument(index, job.entityId);
          }
          await this.repository.markProcessed(job.id);
        } catch (error) {
          await this.repository.markFailed(job.id, job.attempts);
          console.error(`[Search] No se pudo procesar el trabajo ${job.id}.`);
        }
      }
    } catch (error) {
      console.error('[Search] Elasticsearch no está disponible:', error instanceof Error ? error.message : 'Error');
    } finally {
      this.running = false;
    }
  }
}
