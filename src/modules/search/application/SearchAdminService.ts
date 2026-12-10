import type { SearchEnginePort, SearchIndexRepository } from '../domain/ports/SearchPorts';

export class SearchAdminService {
  constructor(
    private readonly engine: SearchEnginePort,
    private readonly repository: SearchIndexRepository
  ) {}

  async rebuild(): Promise<{ queued: number }> {
    await this.engine.rebuildIndices();
    const queued = await this.repository.enqueueRebuildJobs();
    return { queued };
  }
}
