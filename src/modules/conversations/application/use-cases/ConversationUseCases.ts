import {
  ConversationError,
  type ConversationActor,
  type ConversationRepository,
  type ConversationView,
  type MessagePage,
  type MessagePageInput
} from '../../domain/ports/ConversationRepository';

export class ConversationUseCases {
  constructor(private readonly repository: ConversationRepository) {}

  create(actor: ConversationActor): Promise<ConversationView> {
    if (actor.role !== 'CUSTOMER') {
      throw new ConversationError(403, 'Solo el cliente puede iniciar una conversación');
    }

    return this.repository.create(actor.id);
  }

  list(actor: ConversationActor): Promise<ConversationView[]> {
    return this.repository.list(actor);
  }

  async get(id: string, actor: ConversationActor): Promise<ConversationView> {
    const conversation = await this.repository.get(id, actor);
    if (!conversation) {
      throw new ConversationError(404, 'Conversación no encontrada');
    }

    return conversation;
  }

  getMessages(id: string, actor: ConversationActor, page: MessagePageInput): Promise<MessagePage> {
    return this.repository.getMessages(id, actor, page);
  }
}
