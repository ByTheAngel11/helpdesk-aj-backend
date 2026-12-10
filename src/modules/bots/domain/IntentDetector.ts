export type BotIntent =
  | 'ORDER_STATUS'
  | 'ORDER_DELAY'
  | 'ORDER_CANCEL'
  | 'RETURN_REQUEST'
  | 'WARRANTY'
  | 'DAMAGED_PRODUCT'
  | 'WRONG_PRODUCT'
  | 'HUMAN_SUPPORT'
  | 'GREETING'
  | 'AFFIRMATIVE'
  | 'NEGATIVE'
  | 'THANKS'
  | 'GOODBYE'
  | 'CONTINUE'
  | 'SUPPORT_HOURS'
  | 'TICKET_STATUS'
  | 'BACK_TO_MENU';

export type IntentScope =
  | 'ALL'
  | 'BUSINESS'
  | 'CONVERSATIONAL';

interface IntentPattern {
  phrase: string;
  weight: number;
}

interface IntentDefinition {
  intent: BotIntent;
  scope: 'BUSINESS' | 'CONVERSATIONAL';
  patterns: IntentPattern[];
}

export interface IntentResult {
  intent: BotIntent;
  score: number;
}

const INTENTS: IntentDefinition[] = [
  {
    intent: 'ORDER_STATUS',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'pedido', weight: 1 },
      { phrase: 'envio', weight: 1 },
      { phrase: 'rastrear', weight: 4 },
      { phrase: 'seguimiento', weight: 4 },
      { phrase: 'estado del pedido', weight: 5 },
      { phrase: 'donde esta mi pedido', weight: 5 },
      { phrase: 'cuando llega', weight: 4 },
      { phrase: 'cuando llegara', weight: 4 },
      { phrase: 'fecha de entrega', weight: 4 }
    ]
  },
  {
    intent: 'ORDER_DELAY',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'retraso', weight: 4 },
      { phrase: 'retrasado', weight: 4 },
      { phrase: 'demora', weight: 4 },
      { phrase: 'no ha llegado', weight: 5 },
      { phrase: 'no llego', weight: 5 },
      { phrase: 'no llega', weight: 5 },
      { phrase: 'no he recibido', weight: 5 },
      { phrase: 'tarda mucho', weight: 4 }
    ]
  },
  {
    intent: 'ORDER_CANCEL',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'cancelar', weight: 4 },
      { phrase: 'cancelacion', weight: 4 },
      { phrase: 'anular pedido', weight: 5 },
      { phrase: 'cancelar mi pedido', weight: 5 },
      { phrase: 'ya no quiero el pedido', weight: 5 }
    ]
  },
  {
    intent: 'RETURN_REQUEST',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'devolucion', weight: 4 },
      { phrase: 'devolver', weight: 4 },
      { phrase: 'reembolso', weight: 4 },
      { phrase: 'regresar el producto', weight: 5 },
      { phrase: 'devolver mi compra', weight: 5 },
      { phrase: 'retornar producto', weight: 4 }
    ]
  },
  {
    intent: 'WARRANTY',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'garantia', weight: 4 },
      { phrase: 'poliza', weight: 3 },
      { phrase: 'hacer valida mi garantia', weight: 5 },
      { phrase: 'hacer efectiva la garantia', weight: 5 },
      { phrase: 'cubre la garantia', weight: 5 }
    ]
  },
  {
    intent: 'DAMAGED_PRODUCT',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'roto', weight: 4 },
      { phrase: 'danado', weight: 4 },
      { phrase: 'defectuoso', weight: 4 },
      { phrase: 'averiado', weight: 4 },
      { phrase: 'descompuesto', weight: 4 },
      { phrase: 'no funciona', weight: 5 },
      { phrase: 'llego golpeado', weight: 5 },
      { phrase: 'no enciende', weight: 5 }
    ]
  },
  {
    intent: 'WRONG_PRODUCT',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'producto incorrecto', weight: 5 },
      { phrase: 'producto equivocado', weight: 5 },
      { phrase: 'otro producto', weight: 4 },
      { phrase: 'no es lo que pedi', weight: 5 },
      { phrase: 'me enviaron algo diferente', weight: 5 },
      { phrase: 'pedido incorrecto', weight: 5 }
    ]
  },
  {
    intent: 'HUMAN_SUPPORT',
    scope: 'BUSINESS',
    patterns: [
      { phrase: 'hablar con un agente', weight: 5 },
      { phrase: 'hablar con una persona', weight: 5 },
      { phrase: 'atencion humana', weight: 5 },
      { phrase: 'quiero un asesor', weight: 5 },
      { phrase: 'necesito un agente', weight: 5 },
      { phrase: 'hablar con un humano', weight: 5 },
      { phrase: 'comunicarme con un agente', weight: 5 },
      { phrase: 'pasame con un agente', weight: 5 }
    ]
  },
  {
    intent: 'GREETING',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'hola', weight: 3 },
      { phrase: 'buenas', weight: 3 },
      { phrase: 'buenos dias', weight: 4 },
      { phrase: 'buenas tardes', weight: 4 },
      { phrase: 'buenas noches', weight: 4 }
    ]
  },
  {
    intent: 'AFFIRMATIVE',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'si', weight: 3 },
      { phrase: 'claro', weight: 3 },
      { phrase: 'correcto', weight: 3 },
      { phrase: 'de acuerdo', weight: 4 },
      { phrase: 'por supuesto', weight: 4 },
      { phrase: 'si me sirvio', weight: 5 }
    ]
  },
  {
    intent: 'NEGATIVE',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'no', weight: 3 },
      { phrase: 'todavia no', weight: 4 },
      { phrase: 'no me sirvio', weight: 5 },
      { phrase: 'no se resolvio', weight: 5 },
      { phrase: 'sigo teniendo problemas', weight: 5 },
      { phrase: 'no gracias', weight: 5 }
    ]
  },
  {
    intent: 'THANKS',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'gracias', weight: 3 },
      { phrase: 'muchas gracias', weight: 4 },
      { phrase: 'te agradezco', weight: 4 },
      { phrase: 'muy amable', weight: 4 }
    ]
  },
  {
    intent: 'GOODBYE',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'adios', weight: 4 },
      { phrase: 'hasta luego', weight: 4 },
      { phrase: 'hasta pronto', weight: 4 },
      { phrase: 'eso es todo', weight: 5 },
      { phrase: 'terminar conversacion', weight: 5 }
    ]
  },
  {
    intent: 'CONTINUE',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'continuar', weight: 4 },
      { phrase: 'siguiente', weight: 4 },
      { phrase: 'adelante', weight: 4 },
      { phrase: 'proseguir', weight: 4 }
    ]
  },
  {
    intent: 'BACK_TO_MENU',
    scope: 'CONVERSATIONAL',
    patterns: [
      { phrase: 'menu', weight: 3 },
      { phrase: 'volver al menu', weight: 5 },
      { phrase: 'otra consulta', weight: 5 },
      { phrase: 'regresar al inicio', weight: 5 },
      { phrase: 'otro problema', weight: 4 }
    ]
    },
    {
    intent: 'SUPPORT_HOURS',
    scope: 'BUSINESS',
    patterns: [
        { phrase: 'horario', weight: 4 },
        { phrase: 'horarios', weight: 4 },
        { phrase: 'horario de atencion', weight: 5 },
        { phrase: 'a que hora atienden', weight: 5 }
    ]
    },
    {
    intent: 'TICKET_STATUS',
    scope: 'BUSINESS',
    patterns: [
        { phrase: 'estado de mi ticket', weight: 5 },
        { phrase: 'seguimiento de mi ticket', weight: 5 },
        { phrase: 'consultar seguimiento', weight: 5 },
        { phrase: 'mis tickets', weight: 4 },
        { phrase: 'estado de mi solicitud', weight: 5 }
    ]
    },
];

export class IntentDetector {
  normalize(value: string): string {
    return value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  detect(
    message: string,
    scope: IntentScope = 'ALL'
  ): IntentResult | null {
    if (!message || message.length > 1000) {
      return null;
    }

    const normalized = this.normalize(message);

    if (!normalized) {
      return null;
    }

    const text = ` ${normalized} `;

    const results = INTENTS
      .filter(definition =>
        scope === 'ALL' || definition.scope === scope
      )
      .map(definition => ({
        intent: definition.intent,
        score: definition.patterns.reduce(
          (score, pattern) => {
            const phrase = this.normalize(pattern.phrase);

            return text.includes(` ${phrase} `)
              ? score + pattern.weight
              : score;
          },
          0
        )
      }))
      .sort((a, b) => b.score - a.score);

    const businessResults = results.filter(result =>
    INTENTS.some(definition =>
        definition.intent === result.intent &&
        definition.scope === 'BUSINESS'
    ) && result.score >= 3
    );

    const candidates =
    scope === 'ALL' && businessResults.length > 0
        ? businessResults
        : results;

    const first = candidates[0];
    const second = candidates[1];

    if (!first || first.score < 3) {
      return null;
    }

    if (second && first.score === second.score) {
      return null;
    }

    return first;
  }
}