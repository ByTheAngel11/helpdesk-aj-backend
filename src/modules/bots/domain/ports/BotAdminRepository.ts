import type { BotNodeType } from '../BotTypes';

export type BotGraphOptionInput = {
  key: string;
  label: string;
  nextKey: string | null;
  sortOrder: number;
};

export type BotGraphNodeInput = {
  key: string;
  nodeType: BotNodeType;
  content: string;
  isStart: boolean;
  options: BotGraphOptionInput[];
};

export interface BotAdminRepository {
  list(): Promise<unknown[]>;
  get(flowId: string): Promise<unknown | null>;
  create(name: string, actorId: string): Promise<unknown>;
  createDraft(flowId: string, actorId: string): Promise<unknown>;
  saveDraft(versionId: string, nodes: BotGraphNodeInput[], actorId: string): Promise<unknown>;
  publish(versionId: string, actorId: string): Promise<unknown>;
  setActive(flowId: string, isActive: boolean, actorId: string): Promise<unknown>;
}

export class BotAdminError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'BotAdminError';
  }
}
