export type ConversationActor = {
  id: string;
  role: 'CUSTOMER' | 'AGENT' | 'ADMIN';
};

export type ConversationView = {
  id: string;
  userId: string | null;
  guestSessionId: string | null;
  ticketId: string | null;
  attentionState: 'BOT' | 'WAITING_AGENT' | 'HUMAN' | 'FINISHED';
  createdAt: Date;
  updatedAt: Date;
};

export type MessageView = {
  id: string;
  conversationId: string;
  senderType: 'CUSTOMER' | 'AGENT' | 'BOT' | 'SYSTEM';
  senderUserId: string | null;
  body: string;
  clientMessageId: string | null;
  createdAt: Date;
};

export type MessagePageInput = {
  limit: number;
  afterId?: string;
};

export type MessagePage = {
  messages: MessageView[];
  nextAfterId: string | null;
};

export type SendMessageInput = {
  body: string;
  clientMessageId: string;
};

export type SendMessageResult = {
  message: MessageView;
  created: boolean;
};

export class ConversationError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export interface ConversationRepository {
  create(customerId: string): Promise<ConversationView>;
  list(actor: ConversationActor): Promise<ConversationView[]>;
  get(id: string, actor: ConversationActor): Promise<ConversationView | null>;
  getMessages(id: string, actor: ConversationActor, page: MessagePageInput): Promise<MessagePage>;
  sendMessage(id: string, actor: ConversationActor, input: SendMessageInput): Promise<SendMessageResult>;
}
