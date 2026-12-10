export type KnowledgeArticleInput = {
  title: string;
  content: string;
};

export interface KnowledgeRepository {
  list(): Promise<unknown[]>;
  get(id: string): Promise<unknown | null>;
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
