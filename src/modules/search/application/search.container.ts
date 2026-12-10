import { ElasticsearchAdapter } from '../adapters/outbound/ElasticsearchAdapter';
import { PrismaSearchRepository } from '../adapters/outbound/PrismaSearchRepository';
import { SearchIndexWorker } from './SearchIndexWorker';
import { SearchService } from './SearchService';
import { SearchAdminService } from './SearchAdminService';

export const searchEngine = new ElasticsearchAdapter();
export const searchRepository = new PrismaSearchRepository();
export const searchWorker = new SearchIndexWorker(searchEngine, searchRepository);
export const searchService = new SearchService(searchEngine, searchRepository);
export const searchAdminService = new SearchAdminService(searchEngine, searchRepository);
