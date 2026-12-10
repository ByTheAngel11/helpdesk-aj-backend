import type { BotNode, BotResult } from '../BotTypes';
import type { ConversationActor } from '../../../conversations/domain/ports/ConversationRepository';

export interface BotSessionState {
  id: string;
  conversationId: string;
  versionId: string;
  currentNodeId: string | null;
  invalidAttempts: number;
  finishedAt: Date | null;
}

export interface StartBotSessionInput {
  conversationId: string;
  actor: ConversationActor;
  node: BotNode;
}

export interface SaveBotResultInput {
  session: BotSessionState;
  actor: ConversationActor;
  customerMessage: string;
  result: BotResult;
  nextNode?: BotNode;
  targetVersionId?: string;
}

export class BotSessionError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'BotSessionError';
  }
}

export interface BotSessionRepository {
  findActiveSession(
    conversationId: string,
    actor: ConversationActor
  ): Promise<BotSessionState | null>;

  start(
    input: StartBotSessionInput
  ): Promise<BotSessionState>;

  saveResult(
    input: SaveBotResultInput
  ): Promise<BotSessionState>;

  findPendingEscalation(
    conversationId: string,
    actor: ConversationActor
    ): Promise<BotSessionState | null>;
}