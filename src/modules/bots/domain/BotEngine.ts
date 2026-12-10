import type {
  BotNode,
  BotInput,
  BotResult
} from './BotTypes';

export class BotEngine {
  process(
    node: BotNode,
    input: BotInput,
    invalidAttempts: number
  ): BotResult {
    if (node.nodeType === 'END') {
      return this.finish(node.content);
    }

    if (input.requestAgent || node.nodeType === 'HANDOFF') {
      return {
        action: 'HANDOFF',
        message: 'Te comunicaremos con un agente.',
        nextNodeId: null,
        invalidAttempts: 0
      };
    }

    switch (node.nodeType) {
      case 'MESSAGE':
        return this.processOption(node, input, invalidAttempts);

      case 'CHOICE':
        return this.processOption(node, input, invalidAttempts);

      case 'TEXT_INPUT':
        return this.processText(node, input, invalidAttempts);
    }
  }

  private processOption(
    node: BotNode,
    input: BotInput,
    invalidAttempts: number
  ): BotResult {
    const option = input.optionId
      ? node.options.find(item => item.id === input.optionId)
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

    return this.advance(node.options[0].nextNodeId);
  }

  private advance(nextNodeId: string | null): BotResult {
    if (!nextNodeId) {
      return this.finish('Gracias por contactarnos.');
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
        message: 'No pude reconocer tu respuesta. ¿Deseas hablar con un agente?',
        nextNodeId: node.id,
        invalidAttempts: attempts
      };
    }

    return {
      action: 'INVALID_INPUT',
      message: 'No reconocí tu respuesta. Inténtalo nuevamente.',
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

  private normalizeText(value: string): string {
    return value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private findOptionByText(
    node: BotNode,
    value?: string
  ) {
    if (!value || value.length > 1000) {
      return undefined;
    }

    const text = this.normalizeText(value);

    const exact = node.options.find(
      option => this.normalizeText(option.label) === text
    );

    if (exact) {
      return exact;
    }

    const aliases: Record<string, string[]> = {
      'continuar': [
        'siguiente', 'adelante'
      ],
      'consultar estado del pedido': [
        'donde esta mi pedido', 'seguimiento',
        'estado de mi pedido', 'rastrear pedido'
      ],
      'pedido retrasado': [
        'retraso', 'no ha llegado',
        'no llego', 'demora'
      ],
      'cancelar pedido': [
        'cancelar', 'cancelacion'
      ],
      'solicitar devolucion': [
        'devolver', 'devolucion', 'reembolso'
      ],
      'consultar garantia': [
        'garantia', 'requisitos de garantia'
      ],
      'producto defectuoso': [
        'defectuoso', 'no funciona',
        'averiado', 'descompuesto', 'roto',
        'danado'
      ],
      'producto incorrecto': [
        'incorrecto', 'equivocado',
        'otro producto'
      ],
      'hablar con un agente': [
        'agente', 'asesor', 'operador',
        'atencion humana', 'persona'
      ],
      'finalizar': [
        'gracias', 'adios', 'terminar',
        'eso es todo'
      ],
      'volver al menu': [
        'menu', 'regresar', 'otra consulta'
      ]
    };

    const matches = node.options.filter(option => {
      const label = this.normalizeText(option.label);
      const phrases = [label, ...(aliases[label] ?? [])];

      return phrases.some(phrase =>
        (` ${text} `).includes(` ${phrase} `)
      );
    });

    return matches.length === 1
      ? matches[0]
      : undefined;
  }
}