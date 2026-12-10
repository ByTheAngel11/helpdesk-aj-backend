
import { BotEngine } from '../domain/BotEngine';
import type { BotInput, BotNode } from '../domain/BotTypes';
import type { ConversationActor } from '../../conversations/domain/ports/ConversationRepository';
import type {
  BotFlowRepository
} from '../domain/ports/BotFlowRepository';

import {
  BotSessionError,
  type BotSessionRepository,
  type BotSessionState
} from '../domain/ports/BotSessionRepository';

export class BotService {
  private readonly engine = new BotEngine();

  constructor(
    private readonly flows: BotFlowRepository,
    private readonly sessions: BotSessionRepository
  ) {}

  listFlows() {
    return this.flows.listPublishedFlows();
  }

  async start(
    conversationId: string,
    actor: ConversationActor,
    flowId: string
  ) {
    const flow = await this.flows.findPublishedFlow(flowId);

    if (!flow) {
      throw new BotSessionError(
        404,
        'Flujo del bot no disponible'
      );
    }

    const node = await this.flows.findStartNode(
      flow.versionId
    );

    if (!node) {
      throw new BotSessionError(
        409,
        'El flujo no tiene un nodo inicial válido'
      );
    }

    const session = await this.sessions.start({
      conversationId,
      actor,
      node
    });

    return this.buildResponse(session, node);
  }

  async getState(
    conversationId: string,
    actor: ConversationActor
  ) {
  const session = await this.sessions.findActiveSession(
    conversationId,
    actor
  );

  if (session) {
    const node = await this.getCurrentNode(session);

    return {
      ...this.buildResponse(session, node),
      requiresEscalation: false
    };
  }

  const pending = await this.sessions.findPendingEscalation(
    conversationId,
    actor
  );

  if (pending) {
    return {
      ...this.buildResponse(pending, null),
      action: 'HANDOFF',
      message: 'Completa tu solicitud de atención humana.',
      requiresEscalation: true
    };
  }

  throw new BotSessionError(
    404,
    'No existe una sesión disponible del bot'
  );
}

  async respond(
    conversationId: string,
    actor: ConversationActor,
    input: BotInput
  ) {
    const session = await this.sessions.findActiveSession(
      conversationId,
      actor
    );

    if (!session) {
      throw new BotSessionError(
        409,
        'No existe una sesión activa del bot'
      );
    }

    const node = await this.getCurrentNode(session);

    let result = this.engine.process(
      node,
      input,
      session.invalidAttempts
    );

    let nextNode: BotNode | undefined;

    if (result.action === 'CONTINUE') {
      if (!result.nextNodeId) {
        throw new BotSessionError(
          409,
          'El flujo no tiene un destino válido'
        );
      }

      nextNode = await this.flows.findNode(
        session.versionId,
        result.nextNodeId
      ) ?? undefined;

      if (!nextNode) {
        throw new BotSessionError(
          409,
          'El nodo destino no pertenece al flujo'
        );
      }

      if (
        nextNode.nodeType === 'END' ||
        nextNode.nodeType === 'HANDOFF'
      ) {
        result = this.engine.process(nextNode, {}, 0);

        result = {
          ...result,
          message: nextNode.content
        };
      }
    }

    const customerMessage = this.resolveCustomerMessage(
      node,
      input
    );

    const updated = await this.sessions.saveResult({
      session,
      actor,
      customerMessage,
      result,
      nextNode
    });

    const finishedNode = updated.finishedAt
      ? null
      : result.action === 'CONTINUE'
        ? nextNode ?? null
        : node;

    return {
      ...this.buildResponse(updated, finishedNode),
      action: result.action,
      message: result.message || finishedNode?.content || '',
      requiresEscalation: result.action === 'HANDOFF'
    };
  }

  private async getCurrentNode(
    session: BotSessionState
  ): Promise<BotNode> {
    if (!session.currentNodeId) {
      throw new BotSessionError(
        409,
        'La sesión no tiene un nodo activo'
      );
    }

    const node = await this.flows.findNode(
      session.versionId,
      session.currentNodeId
    );

    if (!node) {
      throw new BotSessionError(
        409,
        'No se encontró el nodo de la sesión'
      );
    }

    return node;
  }

  private resolveCustomerMessage(
    node: BotNode,
    input: BotInput
  ): string {
    if (input.requestAgent) {
      return 'Solicitar atención de un agente';
    }

    const option = node.options.find(
      (item) => item.id === input.optionId
    );

    if (option) {
      return option.label;
    }

    return input.text?.trim() || 'Respuesta no válida';
  }

  private buildResponse(
    session: BotSessionState,
    node: BotNode | null
  ) {
    return {
      sessionId: session.id,
      conversationId: session.conversationId,
      versionId: session.versionId,
      finished: session.finishedAt !== null,
      invalidAttempts: session.invalidAttempts,
      offerAgent: session.invalidAttempts >= 2,
      node: node
        ? {
            id: node.id,
            type: node.nodeType,
            content: node.content,
            options: node.options.map((option) => ({
              id: option.id,
              label: option.label
            }))
          }
        : null
    };
  }
}
