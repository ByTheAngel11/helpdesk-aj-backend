import type { BotNode, BotResult } from '../BotTypes';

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
  customerId: string;
  node: BotNode;
}

export interface SaveBotResultInput {
  session: BotSessionState;
  customerId: string;
  customerMessage: string;
  result: BotResult;
  nextNode?: BotNode;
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
    customerId: string
  ): Promise<BotSessionState | null>;

  start(
    input: StartBotSessionInput
  ): Promise<BotSessionState>;

  saveResult(
    input: SaveBotResultInput
  ): Promise<BotSessionState>;

  findPendingEscalation(
    conversationId: string,
    customerId: string
    ): Promise<BotSessionState | null>;
}