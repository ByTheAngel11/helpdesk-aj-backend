import type {
  BotNode,
  BotInput,
  BotResult,
  BotOption
} from './BotTypes';

import {
  IntentDetector,
  type BotIntent
} from './IntentDetector';

const OPTION_INTENTS: Record<string, BotIntent[]> = {
  'consultar estado del pedido': ['ORDER_STATUS'],
  'pedido retrasado': ['ORDER_DELAY'],
  'cancelar pedido': ['ORDER_CANCEL'],
  'solicitar devolucion': ['RETURN_REQUEST'],
  'consultar garantia': ['WARRANTY'],
  'producto defectuoso': ['DAMAGED_PRODUCT'],
  'producto incorrecto': ['WRONG_PRODUCT'],
  'hablar con un agente': ['HUMAN_SUPPORT'],
  'continuar': ['CONTINUE'],
  'finalizar': ['GOODBYE'],
  'volver al menu': ['BACK_TO_MENU'],
  'si': ['AFFIRMATIVE'],
  'consultar horarios': ['SUPPORT_HOURS'],
  'consultar seguimiento': ['TICKET_STATUS'],
  'no': ['NEGATIVE']
};

export class BotEngine {
  private readonly detector = new IntentDetector();

  process(
    node: BotNode,
    input: BotInput,
    invalidAttempts: number
  ): BotResult {
    if (node.nodeType === 'END') {
      return this.finish(node.content);
    }

    if (
      input.requestAgent ||
      node.nodeType === 'HANDOFF' ||
      this.requestsHumanSupport(input.text)
    ) {
      return {
        action: 'HANDOFF',
        message: 'Te comunicaremos con un agente.',
        nextNodeId: null,
        invalidAttempts: 0
      };
    }

    switch (node.nodeType) {
      case 'MESSAGE':
      case 'CHOICE':
        return this.processOption(
          node,
          input,
          invalidAttempts
        );

      case 'TEXT_INPUT':
        return this.processText(
          node,
          input,
          invalidAttempts
        );
    }
  }

  private requestsHumanSupport(
    value?: string
  ): boolean {
    if (!value || value.length > 1000) {
      return false;
    }

    const text = this.detector.normalize(value);

    const requests = [
      'agente',
      'asesor',
      'operador',
      'atencion humana',
      'hablar con un agente',
      'quiero hablar con un agente',
      'necesito un agente',
      'quiero un asesor',
      'hablar con una persona',
      'quiero hablar con una persona',
      'hablar con un humano',
      'pasame con un agente',
      'comunicarme con un agente'
    ];

    return requests.includes(text);
  }

  private processOption(
    node: BotNode,
    input: BotInput,
    invalidAttempts: number
  ): BotResult {
    const option = input.optionId
      ? node.options.find(
          item => item.id === input.optionId
        )
      : this.findOptionByText(node, input.text);

    if (!option) {
      return this.invalid(node, invalidAttempts);
    }

    return this.advance(option.nextNodeId);
  }

  private processText(
    node: BotNode,
    input: BotInput,
    invalidAttempts: number
  ): BotResult {
    const text = input.text?.trim();

    if (!text || text.length > 1000) {
      return this.invalid(node, invalidAttempts);
    }

    if (node.options.length !== 1) {
      throw new Error(
        'El nodo de texto debe tener un único destino'
      );
    }

    return this.advance(
      node.options[0].nextNodeId
    );
  }

  private findOptionByText(
    node: BotNode,
    value?: string
  ): BotOption | undefined {
    if (!value || value.length > 1000) {
      return undefined;
    }

    const text = this.detector.normalize(value);

    // Priorizar las opciones explícitas del nodo.
    const exactMatches = node.options.filter(
      option =>
        this.detector.normalize(option.label) === text
    );

    if (exactMatches.length === 1) {
      return exactMatches[0];
    }

    if (exactMatches.length > 1) {
      return undefined;
    }

    // Buscar una intención compatible con el nodo.
    const detected = this.detector.detect(value);

    if (detected) {
      const matches = node.options.filter(option => {
        const label = this.detector.normalize(
          option.label
        );

        const intents = OPTION_INTENTS[label] ?? [];

        return intents.includes(detected.intent);
      });

      if (matches.length === 1) {
        return matches[0];
      }

      return undefined;
    }

    // Compatibilidad con opciones personalizadas.
    const textMatches = node.options.filter(option => {
      const label = this.detector.normalize(
        option.label
      );

      return label.length > 0 &&
        ` ${text} `.includes(` ${label} `);
    });

    return textMatches.length === 1
      ? textMatches[0]
      : undefined;
  }

  private advance(
    nextNodeId: string | null
  ): BotResult {
    if (!nextNodeId) {
      return this.finish(
        'Gracias por contactarnos.'
      );
    }

    return {
      action: 'CONTINUE',
      message: '',
      nextNodeId,
      invalidAttempts: 0
    };
  }

  private invalid(
    node: BotNode,
    invalidAttempts: number
  ): BotResult {
    const attempts = invalidAttempts + 1;

    if (attempts >= 2) {
      return {
        action: 'OFFER_AGENT',
        message:
          'No pude reconocer tu respuesta. ¿Deseas hablar con un agente?',
        nextNodeId: node.id,
        invalidAttempts: attempts
      };
    }

    return {
      action: 'INVALID_INPUT',
      message:
        'No reconocí tu respuesta. Inténtalo nuevamente.',
      nextNodeId: node.id,
      invalidAttempts: attempts
    };
  }

  private finish(message: string): BotResult {
    return {
      action: 'FINISH',
      message,
      nextNodeId: null,
      invalidAttempts: 0
    };
  }
}