export type BotNodeType =
  | 'MESSAGE'
  | 'CHOICE'
  | 'TEXT_INPUT'
  | 'END'
  | 'HANDOFF';

export interface BotOption {
  id: string;
  label: string;
  nextNodeId: string | null;
  sortOrder: number;
}

export interface BotNode {
  id: string;
  versionId: string;
  nodeType: BotNodeType;
  content: string;
  options: BotOption[];
}

export interface BotInput {
  optionId?: string;
  text?: string;
  requestAgent?: boolean;
}

export type BotAction =
  | 'CONTINUE'
  | 'INVALID_INPUT'
  | 'OFFER_AGENT'
  | 'HANDOFF'
  | 'FINISH';

export interface BotResult {
  action: BotAction;
  message: string;
  nextNodeId: string | null;
  invalidAttempts: number;
}