import type { BotNode } from '../BotTypes';

export interface PublishedBotFlow {
  id: string;
  name: string;
  versionId: string;
  versionNumber: number;
}

export interface BotFlowRepository {
  listPublishedFlows(): Promise<PublishedBotFlow[]>;

  findPublishedFlow(
    flowId: string
  ): Promise<PublishedBotFlow | null>;

  findStartNode(
    versionId: string
  ): Promise<BotNode | null>;

  findNode(
    versionId: string,
    nodeId: string
  ): Promise<BotNode | null>;
}