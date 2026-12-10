import { Prisma } from '@prisma/client';
import { prisma } from '../../../../infrastructure/database/prisma';
import type {
  BotAdminRepository,
  BotGraphNodeInput
} from '../../domain/ports/BotAdminRepository';
import { BotAdminError } from '../../domain/ports/BotAdminRepository';

const flowSelect = {
  id: true,
  name: true,
  isActive: true,
  publishedVersionId: true,
  createdAt: true,
  updatedAt: true,
  versions: {
    select: {
      id: true,
      versionNumber: true,
      publishedAt: true,
      createdAt: true
    },
    orderBy: { versionNumber: 'desc' as const }
  }
} satisfies Prisma.BotFlowSelect;

export class PrismaBotAdminRepository implements BotAdminRepository {
  list() {
    return prisma.botFlow.findMany({
      select: flowSelect,
      orderBy: { name: 'asc' }
    });
  }

  get(flowId: string) {
    return prisma.botFlow.findUnique({
      where: { id: flowId },
      select: {
        ...flowSelect,
        versions: {
          select: {
            id: true,
            versionNumber: true,
            publishedAt: true,
            createdAt: true,
            nodes: {
              select: {
                id: true,
                nodeType: true,
                content: true,
                isStart: true,
                options: {
                  select: {
                    id: true,
                    label: true,
                    nextNodeId: true,
                    sortOrder: true
                  },
                  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }]
                }
              },
              orderBy: { id: 'asc' }
            }
          },
          orderBy: { versionNumber: 'desc' }
        }
      }
    });
  }

  async create(name: string, actorId: string) {
    return prisma.$transaction(async tx => {
      const flow = await tx.botFlow.create({ data: { name } });
      const version = await tx.botFlowVersion.create({
        data: { flowId: flow.id, versionNumber: 1 }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'BOT_FLOW_CREATED',
          entityType: 'BOT_FLOW',
          entityId: flow.id,
          metadata: { versionId: version.id }
        }
      });
      return { ...flow, versions: [version] };
    });
  }

  async createDraft(flowId: string, actorId: string) {
    return prisma.$transaction(async tx => {
      const flow = await tx.botFlow.findUnique({
        where: { id: flowId },
        include: {
          versions: {
            orderBy: { versionNumber: 'desc' },
            take: 1,
            include: { nodes: { include: { options: true } } }
          }
        }
      });
      if (!flow) throw new BotAdminError(404, 'Flujo no encontrado');

      const lastVersion = flow.versions[0];
      if (!lastVersion) throw new BotAdminError(409, 'El flujo no tiene una versión base');

      const version = await tx.botFlowVersion.create({
        data: {
          flowId,
          versionNumber: lastVersion.versionNumber + 1
        }
      });

      const nodeIds = new Map<string, string>();
      for (const node of lastVersion.nodes) {
        const created = await tx.botNode.create({
          data: {
            versionId: version.id,
            nodeType: node.nodeType,
            content: node.content,
            isStart: node.isStart
          }
        });
        nodeIds.set(node.id, created.id);
      }

      for (const node of lastVersion.nodes) {
        for (const option of node.options) {
          await tx.botOption.create({
            data: {
              nodeId: nodeIds.get(node.id)!,
              label: option.label,
              nextNodeId: option.nextNodeId ? nodeIds.get(option.nextNodeId) ?? null : null,
              sortOrder: option.sortOrder
            }
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'BOT_FLOW_DRAFT_CREATED',
          entityType: 'BOT_FLOW_VERSION',
          entityId: version.id,
          metadata: { flowId, versionNumber: version.versionNumber }
        }
      });

      return version;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async saveDraft(versionId: string, nodes: BotGraphNodeInput[], actorId: string) {
    return prisma.$transaction(async tx => {
      const version = await tx.botFlowVersion.findUnique({
        where: { id: versionId },
        include: { flow: { select: { publishedVersionId: true } } }
      });
      if (!version) throw new BotAdminError(404, 'Versión no encontrada');
      if (version.publishedAt || version.flow.publishedVersionId === version.id) {
        throw new BotAdminError(409, 'Las versiones publicadas son inmutables');
      }

      await tx.botOption.deleteMany({
        where: { node: { versionId } }
      });
      await tx.botNode.deleteMany({ where: { versionId } });

      const nodeIds = new Map<string, string>();
      for (const node of nodes) {
        const created = await tx.botNode.create({
          data: {
            versionId,
            nodeType: node.nodeType,
            content: node.content.trim(),
            isStart: node.isStart
          }
        });
        nodeIds.set(node.key, created.id);
      }

      for (const node of nodes) {
        for (const option of node.options) {
          await tx.botOption.create({
            data: {
              nodeId: nodeIds.get(node.key)!,
              label: option.label.trim(),
              nextNodeId: option.nextKey ? nodeIds.get(option.nextKey)! : null,
              sortOrder: option.sortOrder
            }
          });
        }
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'BOT_FLOW_DRAFT_UPDATED',
          entityType: 'BOT_FLOW_VERSION',
          entityId: versionId,
          metadata: { nodeCount: nodes.length }
        }
      });

      return tx.botFlowVersion.findUniqueOrThrow({
        where: { id: versionId },
        include: { nodes: { include: { options: true } } }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async publish(versionId: string, actorId: string) {
    return prisma.$transaction(async tx => {
      const version = await tx.botFlowVersion.findUnique({
        where: { id: versionId },
        include: { nodes: { include: { options: true } } }
      });
      if (!version) throw new BotAdminError(404, 'Versión no encontrada');
      if (version.publishedAt) throw new BotAdminError(409, 'La versión ya fue publicada');

      const starts = version.nodes.filter(node => node.isStart);
      if (starts.length !== 1) throw new BotAdminError(409, 'La versión debe tener exactamente un nodo inicial');

      const nodeIds = new Set(version.nodes.map(node => node.id));
      for (const node of version.nodes) {
        for (const option of node.options) {
          if (option.nextNodeId && !nodeIds.has(option.nextNodeId)) {
            throw new BotAdminError(409, 'La versión contiene destinos fuera del flujo');
          }
        }
      }

      const reachable = new Set<string>();
      const pending = [starts[0].id];
      while (pending.length) {
        const currentId = pending.pop()!;
        if (reachable.has(currentId)) continue;
        reachable.add(currentId);
        const currentNode = version.nodes.find(node => node.id === currentId);
        for (const option of currentNode?.options ?? []) {
          if (option.nextNodeId) pending.push(option.nextNodeId);
        }
      }
      if (reachable.size !== version.nodes.length) {
        throw new BotAdminError(409, 'Todos los nodos deben ser alcanzables desde el inicio');
      }
      if (!version.nodes.some(node => node.nodeType === 'END' || node.nodeType === 'HANDOFF')) {
        throw new BotAdminError(409, 'La versión debe incluir una salida');
      }

      await tx.botFlowVersion.update({
        where: { id: versionId },
        data: { publishedAt: new Date() }
      });
      await tx.botFlow.update({
        where: { id: version.flowId },
        data: { publishedVersionId: versionId, isActive: true }
      });
      await tx.auditLog.create({
        data: {
          actorUserId: actorId,
          action: 'BOT_FLOW_PUBLISHED',
          entityType: 'BOT_FLOW_VERSION',
          entityId: versionId,
          metadata: { flowId: version.flowId, versionNumber: version.versionNumber }
        }
      });
      return { id: versionId, flowId: version.flowId, versionNumber: version.versionNumber, publishedAt: new Date() };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async setActive(flowId: string, isActive: boolean, actorId: string) {
    const result = await prisma.botFlow.updateMany({
      where: { id: flowId },
      data: { isActive }
    });
    if (!result.count) throw new BotAdminError(404, 'Flujo no encontrado');
    await prisma.auditLog.create({
      data: {
        actorUserId: actorId,
        action: isActive ? 'BOT_FLOW_ACTIVATED' : 'BOT_FLOW_DEACTIVATED',
        entityType: 'BOT_FLOW',
        entityId: flowId,
        metadata: { isActive }
      }
    });
    return prisma.botFlow.findUniqueOrThrow({ where: { id: flowId }, select: flowSelect });
  }
}
