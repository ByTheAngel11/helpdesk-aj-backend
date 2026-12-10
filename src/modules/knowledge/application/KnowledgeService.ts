import type { KnowledgeArticleInput, KnowledgeRepository } from '../domain/ports/KnowledgeRepository';
import { KnowledgeError } from '../domain/ports/KnowledgeRepository';

function validate(input: KnowledgeArticleInput): KnowledgeArticleInput {
  const title = input.title.trim();
  const content = input.content.trim();
  if (title.length < 3 || title.length > 200) {
    throw new KnowledgeError(400, 'El título debe contener entre 3 y 200 caracteres');
  }
  if (content.length < 20 || content.length > 20000) {
    throw new KnowledgeError(400, 'El contenido debe contener entre 20 y 20000 caracteres');
  }
  return { title, content };
}

export class KnowledgeService {
  constructor(private readonly repository: KnowledgeRepository) {}

  list(includeInactive = false) {
    return this.repository.list(includeInactive);
  }

  get(id: string, includeInactive = false) {
    return this.repository.get(id, includeInactive);
  }

  create(input: KnowledgeArticleInput, actorId: string) {
    return this.repository.create(validate(input), actorId);
  }

  update(id: string, input: KnowledgeArticleInput, actorId: string) {
    return this.repository.update(id, validate(input), actorId);
  }

  setActive(id: string, isActive: boolean, actorId: string) {
    return this.repository.setActive(id, isActive, actorId);
  }
}
