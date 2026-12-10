export type KnowledgeArticleInput = {
  title: string;
  content: string;
};

export interface KnowledgeRepository {
  list(includeInactive?: boolean): Promise<unknown[]>;
  get(id: string, includeInactive?: boolean): Promise<unknown | null>;
  create(input: KnowledgeArticleInput, actorId: string): Promise<unknown>;
  update(id: string, input: KnowledgeArticleInput, actorId: string): Promise<unknown>;
  setActive(id: string, isActive: boolean, actorId: string): Promise<unknown>;
}

export class KnowledgeError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'KnowledgeError';
  }
}
