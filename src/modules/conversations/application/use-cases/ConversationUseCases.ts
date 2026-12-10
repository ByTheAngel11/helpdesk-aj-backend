import {
  ConversationError,
  type ConversationActor,
  type ConversationRepository,
  type ConversationView,
  type MessagePage,
  type MessagePageInput,
  type SendMessageInput,
  type SendMessageResult
} from '../../domain/ports/ConversationRepository';

export class ConversationUseCases {
  constructor(private readonly repository: ConversationRepository) {}

  create(actor: ConversationActor): Promise<ConversationView> {
    if (actor.role !== 'CUSTOMER' && actor.role !== 'GUEST') {
      throw new ConversationError(403, 'Solo el cliente puede iniciar una conversación');
    }

    return this.repository.create(actor);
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

  sendMessage(id: string, actor: ConversationActor, input: SendMessageInput): Promise<SendMessageResult> {
    const body = input.body.trim();
    const clientMessageId = input.clientMessageId.trim();

    if (body.length < 1 || body.length > 5000) {
      throw new ConversationError(400, 'El mensaje debe contener entre 1 y 5000 caracteres');
    }

    if (clientMessageId.length < 1 || clientMessageId.length > 100) {
      throw new ConversationError(400, 'Identificador de mensaje inválido');
    }

    return this.repository.sendMessage(id, actor, { body, clientMessageId });
  }
}
