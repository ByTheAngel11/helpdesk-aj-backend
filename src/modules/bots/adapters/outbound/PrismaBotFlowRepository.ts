import { prisma } from '../../../../infrastructure/database/prisma';
import type { BotNode } from '../../domain/BotTypes';
import type {
  BotFlowRepository,
  PublishedBotFlow
} from '../../domain/ports/BotFlowRepository';

export class PrismaBotFlowRepository implements BotFlowRepository {
  async listPublishedFlows(): Promise<PublishedBotFlow[]> {
    const flows = await prisma.botFlow.findMany({
      where: {
        isActive: true,
        publishedVersion: {
          is: {
            publishedAt: { not: null }
          }
        }
      },
      include: {
        publishedVersion: true
      },
      orderBy: {
        name: 'asc'
      }
    });

    return flows.flatMap((flow) => {
      const version = flow.publishedVersion;

      if (!version || version.flowId !== flow.id) {
        return [];
      }

      return [{
        id: flow.id,
        name: flow.name,
        versionId: version.id,
        versionNumber: version.versionNumber
      }];
    });
  }

  async findPublishedFlow(
    flowId: string
  ): Promise<PublishedBotFlow | null> {
    const flow = await prisma.botFlow.findFirst({
      where: {
        id: flowId,
        isActive: true,
        publishedVersion: {
          is: {
            publishedAt: { not: null }
          }
        }
      },
      include: {
        publishedVersion: true
      }
    });

    const version = flow?.publishedVersion;

    if (!flow || !version || version.flowId !== flow.id) {
      return null;
    }

    return {
      id: flow.id,
      name: flow.name,
      versionId: version.id,
      versionNumber: version.versionNumber
    };
  }

  async findStartNode(
    versionId: string
  ): Promise<BotNode | null> {
    const nodes = await prisma.botNode.findMany({
      where: {
        versionId,
        isStart: true
      },
      include: {
        options: {
          orderBy: [
            { sortOrder: 'asc' },
            { id: 'asc' }
          ]
        }
      },
      take: 2
    });

    if (nodes.length !== 1) {
      return null;
    }

    return nodes[0];
  }

  async findNode(
    versionId: string,
    nodeId: string
  ): Promise<BotNode | null> {
    return prisma.botNode.findFirst({
      where: {
        id: nodeId,
        versionId
      },
      include: {
        options: {
          orderBy: [
            { sortOrder: 'asc' },
            { id: 'asc' }
          ]
        }
      }
    });
  }
}