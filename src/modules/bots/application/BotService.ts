import { BotEngine } from '../domain/BotEngine';
import { IntentDetector } from '../domain/IntentDetector';

import type {
  BotInput,
  BotNode,
  BotResult
} from '../domain/BotTypes';

import type {
  ConversationActor
} from '../../conversations/domain/ports/ConversationRepository';

import type {
  BotFlowRepository
} from '../domain/ports/BotFlowRepository';

import type {
  OrderActor
} from '../../orders/domain/ports/OrderRepository';

import {
  BotOrderService,
  type BotOrderResult
} from './BotOrderService';

import {
  BotSessionError,
  type BotSessionRepository,
  type BotSessionState
} from '../domain/ports/BotSessionRepository';

import { BotEscalationService } from './BotEscalationService';

export class BotService {
  private readonly engine = new BotEngine();
  private readonly detector = new IntentDetector();

  constructor(
    private readonly flows: BotFlowRepository,
    private readonly sessions: BotSessionRepository,
    private readonly orders: BotOrderService,
    private readonly escalation = new BotEscalationService()
  ) {}

  listFlows() {
    return this.flows.listPublishedFlows();
  }

  async start(
    conversationId: string,
    actor: ConversationActor,
    flowId: string
  ) {
    const flow = await this.flows.findPublishedFlow(
      flowId
    );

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
    const existing = await this.escalation.findExisting(
      conversationId,
      actor
    );

    if (existing) {
      return this.buildEscalatedResponse(
        conversationId,
        existing
      );
    }

    const session =
      await this.sessions.findActiveSession(
        conversationId,
        actor
      );

    if (session) {
      const node = await this.getCurrentNode(
        session
      );

      return {
        ...this.buildResponse(session, node),
        requiresEscalation: false
      };
    }

    const pending =
      await this.sessions.findPendingEscalation(
        conversationId,
        actor
      );

    if (pending) {
      return {
        ...this.buildResponse(pending, null),
        action: 'HANDOFF',
        message:
          'Tu solicitud de atención humana está pendiente.',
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
    input: BotInput,
    guestOrderActor?: OrderActor
  ) {
    const existing = await this.escalation.findExisting(
      conversationId,
      actor
    );

    if (existing) {
      return this.buildEscalatedResponse(
        conversationId,
        existing
      );
    }

    const session =
      await this.sessions.findActiveSession(
        conversationId,
        actor
      );

    if (!session) {
      const pending =
        await this.sessions.findPendingEscalation(
          conversationId,
          actor
        );

      if (pending && input.requestAgent === true) {
        return this.completeEscalation(
          pending,
          actor
        );
      }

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
    let targetVersionId: string | undefined;
    let orderResult: BotOrderResult | undefined;

    const orderActor = this.resolveOrderActor(
      actor,
      guestOrderActor
    );

    const selectedOption = node.options.find(
      option => option.id === input.optionId
    );

    const text =
      input.text ??
      selectedOption?.label ??
      '';

    const normalized = this.detector.normalize(
      text
    );

    const intent = this.detector.detect(
      text,
      'BUSINESS'
    )?.intent;

    const isMenuRequest =
      normalized === 'volver al menu' ||
      this.detector.detect(text)?.intent ===
        'BACK_TO_MENU';

    const isHumanRequest =
      input.requestAgent === true ||
      normalized === 'hablar con un agente' ||
      (
        !input.optionId &&
        result.action === 'HANDOFF' &&
        (
          intent === 'HUMAN_SUPPORT' ||
          ['agente', 'asesor', 'operador']
            .includes(normalized)
        )
      );

    if (
      session.awaitingOrderSelection &&
      !isHumanRequest &&
      !isMenuRequest
    ) {
      orderResult = await this.orders.select(
        orderActor,
        input.text ?? ''
      );

      if (orderResult.awaitingOrderSelection) {
        const attempts =
          session.invalidAttempts + 1;

        if (attempts >= 2) {
          orderResult.message +=
            '\n\n¿Deseas hablar con un agente?';
        }

        result = {
          action: attempts >= 2
            ? 'OFFER_AGENT'
            : 'INVALID_INPUT',
          message: orderResult.message,
          nextNodeId: node.id,
          invalidAttempts: attempts
        };
      } else {
        nextNode = node;

        result = {
          action: 'CONTINUE',
          message: orderResult.message,
          nextNodeId: node.id,
          invalidAttempts: 0
        };
      }
    } else {
      const canChangeFlow =
        (
          result.action === 'INVALID_INPUT' ||
          result.action === 'OFFER_AGENT'
        ) &&
        node.nodeType !== 'TEXT_INPUT' &&
        !input.optionId &&
        !input.requestAgent &&
        Boolean(input.text);

      if (canChangeFlow && input.text) {
        const destination =
          await this.findIntentDestination(
            session,
            input.text
          );

        if (destination) {
          result = destination.result;
          nextNode = destination.node;
          targetVersionId =
            destination.versionId;
        }
      }

      if (result.action === 'CONTINUE') {
        if (!result.nextNodeId) {
          throw new BotSessionError(
            409,
            'El flujo no tiene un destino válido'
          );
        }

        if (!nextNode) {
          nextNode = await this.flows.findNode(
            targetVersionId ?? session.versionId,
            result.nextNodeId
          ) ?? undefined;
        }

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
          result = {
            ...this.engine.process(
              nextNode,
              {},
              0
            ),
            message: nextNode.content
          };

          targetVersionId = undefined;
        }
      }

      const isOrderQuery =
        intent === 'ORDER_STATUS' ||
        intent === 'ORDER_DELAY' ||
        normalized ===
          'consultar estado del pedido' ||
        normalized === 'pedido retrasado';

      if (
        isOrderQuery &&
        result.action === 'CONTINUE' &&
        node.nodeType !== 'TEXT_INPUT'
      ) {
        orderResult = await this.orders.list(
          orderActor
        );
      }
    }

    if (result.action === 'HANDOFF') {
      result = {
        ...result,
        message:
          'Tu consulta requiere atención humana. Estamos registrando tu solicitud.'
      };
    }

    const customerMessage =
      this.resolveCustomerMessage(node, input);

    const updated = await this.sessions.saveResult({
      session,
      actor,
      customerMessage,
      result,
      nextNode,
      targetVersionId,
      selectedOrderCode:
        orderResult?.selectedOrderCode,

      awaitingOrderSelection:
        orderResult?.awaitingOrderSelection ??
        (isMenuRequest ? false : undefined),

      botMessageOverride:
        orderResult?.message
    });

    if (result.action === 'HANDOFF') {
      return this.completeEscalation(
        updated,
        actor
      );
    }

    const finishedNode = updated.finishedAt
      ? null
      : result.action === 'CONTINUE'
        ? nextNode ?? null
        : node;

    return {
      ...this.buildResponse(
        updated,
        finishedNode
      ),
      action: result.action,
      message:
        orderResult?.message ||
        result.message ||
        finishedNode?.content ||
        '',
      requiresEscalation: false
    };
  }

  private async completeEscalation(
    session: BotSessionState,
    actor: ConversationActor
  ) {
    try {
      const escalation =
        await this.escalation.escalate(
          session.conversationId,
          actor,
          session.selectedOrderCode
        );

      return this.buildEscalatedResponse(
        session.conversationId,
        escalation
      );
    } catch (error) {
      console.error(
        'No se completó el escalamiento automático:',
        error
      );

      return {
        ...this.buildResponse(session, null),
        action: 'HANDOFF',
        message:
          'No pudimos completar automáticamente tu solicitud. Puedes solicitar atención humana manualmente.',
        requiresEscalation: true
      };
    }
  }

  private buildEscalatedResponse(
    conversationId: string,
    escalation: {
      ticketId: string;
      ticketCode: string;
      assignedAgentId: string | null;
      attentionState: string;
    }
  ) {
    const assigned = Boolean(
      escalation.assignedAgentId
    );

    return {
      conversationId,
      finished: true,
      offerAgent: false,
      invalidAttempts: 0,
      awaitingOrderSelection: false,
      requiresEscalation: false,
      action: 'ESCALATED',
      node: null,
      ticketId: escalation.ticketId,
      ticketCode: escalation.ticketCode,
      assignedAgentId:
        escalation.assignedAgentId,
      attentionState:
        escalation.attentionState,
      message: assigned
        ? `Tu ticket ${escalation.ticketCode} fue registrado y asignado a un agente.`
        : `Tu ticket ${escalation.ticketCode} fue registrado. Está pendiente de asignación.`
    };
  }

  private async findIntentDestination(
    session: BotSessionState,
    message: string
  ): Promise<{
    result: BotResult;
    node: BotNode;
    versionId: string;
  } | null> {
    const intent = this.detector.detect(
      message,
      'BUSINESS'
    );

    if (
      !intent ||
      intent.intent === 'HUMAN_SUPPORT'
    ) {
      return null;
    }

    const publishedFlows =
      await this.flows.listPublishedFlows();

    const candidates: Array<{
      result: BotResult;
      node: BotNode;
      versionId: string;
    }> = [];

    const versions = [
      session.versionId,
      ...publishedFlows
        .filter(flow =>
          flow.versionId !== session.versionId
        )
        .map(flow => flow.versionId)
    ];

    for (const versionId of versions) {
      const startNode =
        await this.flows.findStartNode(
          versionId
        );

      if (!startNode) {
        continue;
      }

      const result = this.engine.process(
        startNode,
        { text: message },
        0
      );

      if (
        result.action !== 'CONTINUE' ||
        !result.nextNodeId
      ) {
        continue;
      }

      const destination =
        await this.flows.findNode(
          versionId,
          result.nextNodeId
        );

      if (
        !destination ||
        destination.nodeType === 'END' ||
        destination.nodeType === 'HANDOFF'
      ) {
        continue;
      }

      const candidate = {
        result,
        node: destination,
        versionId
      };

      if (versionId === session.versionId) {
        return candidate;
      }

      candidates.push(candidate);
    }

    return candidates.length === 1
      ? candidates[0]
      : null;
  }

  private resolveOrderActor(
    actor: ConversationActor,
    guestOrderActor?: OrderActor
  ): OrderActor {
    if (actor.role === 'CUSTOMER') {
      return {
        id: actor.id,
        role: 'CUSTOMER'
      };
    }

    if (actor.role === 'GUEST') {
      if (
        guestOrderActor?.role === 'GUEST' &&
        guestOrderActor.id === actor.id
      ) {
        return guestOrderActor;
      }

      return {
        id: actor.id,
        role: 'GUEST',
        email: '',
        verified: false
      };
    }

    throw new BotSessionError(
      403,
      'El usuario no puede utilizar el bot'
    );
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
      item => item.id === input.optionId
    );

    if (option) {
      return option.label;
    }

    return input.text?.trim() ||
      'Respuesta no válida';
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
      selectedOrderCode:
        session.selectedOrderCode,
      awaitingOrderSelection:
        session.awaitingOrderSelection,

      node: node
        ? {
            id: node.id,
            type: node.nodeType,
            content: session.awaitingOrderSelection
              ? 'Escribe el código del pedido que deseas consultar.'
              : node.content,

            options: node.options
              .filter(option =>
                !session.awaitingOrderSelection ||
                [
                  'volver al menu',
                  'hablar con un agente'
                ].includes(
                  this.detector.normalize(
                    option.label
                  )
                )
              )
              .map(option => ({
                id: option.id,
                label: option.label
              }))
          }
        : null
    };
  }
}