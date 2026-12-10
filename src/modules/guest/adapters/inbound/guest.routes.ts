import {
  Router,
  type Request,
  type Response,
  type NextFunction
} from 'express';

import rateLimit from 'express-rate-limit';
import { z } from 'zod';

import {
  GuestSessionError,
  type GuestSessionView
} from '../../domain/ports/GuestSessionRepository';

import {
  guestSessionService as sessions
} from '../../application/guest-session.container';

import { ConversationUseCases } from '../../../conversations/application/use-cases/ConversationUseCases';
import { ConversationError } from '../../../conversations/domain/ports/ConversationRepository';
import { PrismaConversationRepository } from '../../../conversations/adapters/outbound/PrismaConversationRepository';

import { BotService } from '../../../bots/application/BotService';
import { BotOrderService } from '../../../bots/application/BotOrderService';
import { BotSessionError } from '../../../bots/domain/ports/BotSessionRepository';
import { PrismaBotFlowRepository } from '../../../bots/adapters/outbound/PrismaBotFlowRepository';
import { PrismaBotSessionRepository } from '../../../bots/adapters/outbound/PrismaBotSessionRepository';

import { OrderService } from '../../../orders/application/OrderService';
import { OrderError } from '../../../orders/domain/ports/OrderRepository';
import { PrismaOrderRepository } from '../../../orders/adapters/outbound/PrismaOrderRepository';

import { TicketUseCases } from '../../../tickets/application/use-cases/TicketUseCases';

import {
  PrismaTicketRepository,
  TicketDomainError
} from '../../../tickets/adapters/outbound/PrismaTicketRepository';

import {
  ticketLifecycleService,
  LifecycleError
} from '../../../tickets/application/TicketLifecycleService';

import { agentService } from '../../../agents/application/AgentService';

import {
  publishConversationMessage
} from '../../../../infrastructure/realtime/message-publisher';

import {
  publishNotificationUpdates
} from '../../../../infrastructure/realtime/notification-updates';

declare global {
  namespace Express {
    interface Request {
      guestSession?: GuestSessionView;
    }
  }
}

const router = Router();
const cookieName = 'helpdesk_guest';
const isProduction = process.env.NODE_ENV === 'production';

const cookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax' as const,
  path: '/'
};

const conversations = new ConversationUseCases(
  new PrismaConversationRepository()
);

const bots = new BotService(
  new PrismaBotFlowRepository(),
  new PrismaBotSessionRepository(),
  new BotOrderService(
    new OrderService(
      new PrismaOrderRepository()
    )
  )
);

const tickets = new TicketUseCases(
  new PrismaTicketRepository()
);

const createLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const verificationLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const identitySchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254)
}).strict();

const codeSchema = z.object({
  code: z.string().regex(/^\d{6}$/)
}).strict();

const idSchema = z.uuid();

const createConversationSchema = z.object({}).strict();

const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  clientMessageId: z.string().trim().min(1).max(100)
}).strict();

const startBotSchema = z.object({
  flowId: z.uuid()
}).strict();

const respondBotSchema = z.object({
  optionId: z.uuid().optional(),
  text: z.string().max(1000).optional(),
  requestAgent: z.literal(true).optional()
}).strict().refine(value => [
  value.optionId !== undefined,
  value.text !== undefined,
  value.requestAgent === true
].filter(Boolean).length === 1, {
  message: 'Se requiere exactamente un tipo de respuesta'
});

const escalationSchema = z.object({
  categoryId: z.uuid(),
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(10).max(5000),
  orderId: z.uuid().optional()
}).strict();

const reasonSchema = z.object({
  reason: z.string().trim().min(5).max(1000)
}).strict();

const pageSchema = z.object({
  limit: z.string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(100))
    .optional(),

  afterId: z.uuid().optional()
}).strict();

type AsyncHandler = (
  req: Request,
  res: Response
) => Promise<void>;

function wrap(handler: AsyncHandler) {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (
        error instanceof GuestSessionError ||
        error instanceof ConversationError ||
        error instanceof BotSessionError ||
        error instanceof TicketDomainError ||
        error instanceof LifecycleError ||
        error instanceof OrderError
      ) {
        res.status(error.statusCode).json({
          error: error.message
        });

        return;
      }

      next(error);
    });
  };
}

export async function requireGuestAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const session = await sessions.authenticate(
      req.cookies?.[cookieName]
    );

    if (!session) {
      res.status(401).json({
        error: 'Sesión de invitado inválida o expirada'
      });

      return;
    }

    req.guestSession = session;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireVerifiedGuest(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (
    !req.guestSession?.verifiedAt ||
    !req.guestSession.email
  ) {
    res.status(403).json({
      error: 'Verifica tu correo para acceder a esta información'
    });

    return;
  }

  next();
}

function idOr400(
  req: Request,
  res: Response
): string | null {
  const parsed = idSchema.safeParse(req.params.id);

  if (!parsed.success) {
    res.status(400).json({
      error: 'ID inválido'
    });

    return null;
  }

  return parsed.data;
}

router.post(
  '/sessions',
  createLimiter,
  wrap(async (_req, res) => {
    const result = await sessions.create();

    res.cookie(cookieName, result.token, {
      ...cookieOptions,
      maxAge: 24 * 60 * 60 * 1000
    });

    res.status(201).json({
      session: result.session
    });
  })
);

router.get(
  '/sessions/me',
  requireGuestAuth,
  (req, res) => {
    res.json({
      session: req.guestSession
    });
  }
);

router.patch(
  '/sessions/me',
  requireGuestAuth,
  wrap(async (req, res) => {
    const body = identitySchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos',
        details: z.flattenError(body.error)
      });

      return;
    }

    const session = await sessions.updateIdentity(
      req.guestSession!.id,
      body.data
    );

    req.guestSession = session;

    res.json({ session });
  })
);

router.post(
  '/sessions/me/verifications',
  requireGuestAuth,
  verificationLimiter,
  wrap(async (req, res) => {
    await sessions.requestVerification(
      req.guestSession!
    );

    res.status(202).json({
      message: 'Se ha solicitado el envío del código de verificación'
    });
  })
);

router.post(
  '/sessions/me/verifications/confirm',
  requireGuestAuth,
  verificationLimiter,
  wrap(async (req, res) => {
    const body = codeSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Código inválido'
      });

      return;
    }

    const verified = await sessions.confirmVerification(
      req.guestSession!.id,
      body.data.code
    );

    if (!verified) {
      res.status(400).json({
        error: 'El código no es válido'
      });

      return;
    }

    res.json({ verified: true });
  })
);

router.delete(
  '/sessions/me',
  requireGuestAuth,
  wrap(async (req, res) => {
    await sessions.revoke(req.guestSession!.id);

    res.clearCookie(cookieName, cookieOptions);
    res.status(204).send();
  })
);

router.get(
  '/categories',
  requireGuestAuth,
  wrap(async (_req, res) => {
    res.json({
      categories: await tickets.listCategories()
    });
  })
);

router.post(
  '/conversations',
  requireGuestAuth,
  wrap(async (req, res) => {
    const body = createConversationSchema.safeParse(
      req.body ?? {}
    );

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const conversation = await conversations.create({
      id: req.guestSession!.id,
      role: 'GUEST'
    });

    res.status(201).json({ conversation });
  })
);

router.get(
  '/conversations',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const result = await conversations.list({
      id: req.guestSession!.id,
      role: 'GUEST'
    });

    res.json({ conversations: result });
  })
);

router.get(
  '/conversations/:id',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const conversation = await conversations.get(id, {
      id: req.guestSession!.id,
      role: 'GUEST'
    });

    res.json({ conversation });
  })
);

router.get(
  '/conversations/:id/messages',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const query = pageSchema.safeParse(req.query);

    if (!query.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const result = await conversations.getMessages(
      id,
      {
        id: req.guestSession!.id,
        role: 'GUEST'
      },
      {
        limit: query.data.limit ?? 50,
        afterId: query.data.afterId
      }
    );

    res.json(result);
  })
);

router.post(
  '/conversations/:id/messages',
  requireGuestAuth,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const body = sendMessageSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const result = await conversations.sendMessage(
      id,
      {
        id: req.guestSession!.id,
        role: 'GUEST'
      },
      body.data
    );

    if (result.created) {
      await publishConversationMessage(
        result.message
      );

      if (result.notificationRecipientIds.length) {
        await publishNotificationUpdates(
          result.notificationRecipientIds
        );
      }
    }

    const {
      notificationRecipientIds: _recipientIds,
      ...response
    } = result;

    res.status(result.created ? 201 : 200).json(response);
  })
);

router.get(
  '/bot/flows',
  requireGuestAuth,
  wrap(async (_req, res) => {
    res.json({
      flows: await bots.listFlows()
    });
  })
);

router.post(
  '/conversations/:id/bot/start',
  requireGuestAuth,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const body = startBotSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const state = await bots.start(
      id,
      {
        id: req.guestSession!.id,
        role: 'GUEST'
      },
      body.data.flowId
    );

    res.status(201).json({ state });
  })
);

router.get(
  '/conversations/:id/bot/state',
  requireGuestAuth,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const state = await bots.getState(id, {
      id: req.guestSession!.id,
      role: 'GUEST'
    });

    res.json({ state });
  })
);

router.post(
  '/conversations/:id/bot/respond',
  requireGuestAuth,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const body = respondBotSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const guest = req.guestSession!;

    const state = await bots.respond(
      id,
      {
        id: guest.id,
        role: 'GUEST'
      },
      body.data,
      {
        id: guest.id,
        role: 'GUEST',
        email: guest.email ?? '',
        verified: Boolean(guest.verifiedAt)
      }
    );

    res.json({ state });
  })
);

router.post(
  '/conversations/:id/escalate',
  requireGuestAuth,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const body = escalationSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    if (
      body.data.orderId &&
      !req.guestSession!.verifiedAt
    ) {
      res.status(403).json({
        error: 'Verifica tu correo para asociar un pedido'
      });

      return;
    }

    const result = await tickets.escalate({
      ...body.data,
      guestSessionId: req.guestSession!.id,
      conversationId: id
    });

    if (result.created) {
      try {
        await agentService.dispatch();
      } catch (error) {
        console.error(
          'Asignación automática pendiente:',
          error
        );
      }
    }

    res.status(result.created ? 201 : 200).json(result);
  })
);

router.get(
  '/tickets',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const result = await tickets.list(
      req.guestSession!.id,
      'GUEST'
    );

    res.json({ tickets: result });
  })
);

router.get(
  '/tickets/:id',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const ticket = await tickets.get(
      id,
      req.guestSession!.id,
      'GUEST'
    );

    if (!ticket) {
      res.status(404).json({
        error: 'Ticket no encontrado'
      });

      return;
    }

    res.json({ ticket });
  })
);

router.get(
  '/tickets/:id/history',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    res.json({
      history: await ticketLifecycleService.history(
        id,
        {
          id: req.guestSession!.id,
          role: 'GUEST'
        }
      )
    });
  })
);

router.patch(
  '/tickets/:id/reopen',
  requireGuestAuth,
  requireVerifiedGuest,
  wrap(async (req, res) => {
    const id = idOr400(req, res);
    if (!id) return;

    const body = reasonSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const ticket = await ticketLifecycleService.reopen(
      id,
      {
        id: req.guestSession!.id,
        role: 'GUEST'
      },
      body.data.reason
    );

    res.json({ ticket });
  })
);

export const guestRouter = router;