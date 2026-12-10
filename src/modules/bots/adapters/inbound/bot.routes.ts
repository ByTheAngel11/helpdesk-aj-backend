import {
  Router,
  type Request,
  type Response,
  type NextFunction
} from 'express';

import { z } from 'zod';

import {
  requireAuth,
  requireRole
} from '../../../auth/adapters/inbound/auth.routes';

import { BotService } from '../../application/BotService';
import { BotOrderService } from '../../application/BotOrderService';

import { BotSessionError } from '../../domain/ports/BotSessionRepository';

import { PrismaBotFlowRepository } from '../outbound/PrismaBotFlowRepository';
import { PrismaBotSessionRepository } from '../outbound/PrismaBotSessionRepository';

import { OrderService } from '../../../orders/application/OrderService';
import { PrismaOrderRepository } from '../../../orders/adapters/outbound/PrismaOrderRepository';
import { OrderError } from '../../../orders/domain/ports/OrderRepository';

export const botRouter = Router();

const botService = new BotService(
  new PrismaBotFlowRepository(),
  new PrismaBotSessionRepository(),
  new BotOrderService(
    new OrderService(
      new PrismaOrderRepository()
    )
  )
);

const idSchema = z.uuid();

const startSchema = z.object({
  flowId: z.uuid()
}).strict();

const responseSchema = z.object({
  optionId: z.uuid().optional(),
  text: z.string().max(1000).optional(),
  requestAgent: z.literal(true).optional()
}).strict().refine(
  input => [
    input.optionId !== undefined,
    input.text !== undefined,
    input.requestAgent === true
  ].filter(Boolean).length === 1,
  {
    message: 'Se requiere exactamente un tipo de respuesta'
  }
);

type Handler = (
  req: Request,
  res: Response
) => Promise<void>;

function wrap(handler: Handler) {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    handler(req, res).catch(error => {
      if (
        error instanceof BotSessionError ||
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

botRouter.use(
  requireAuth,
  requireRole('CUSTOMER')
);

botRouter.get('/flows', wrap(async (_req, res) => {
  const flows = await botService.listFlows();

  res.json({ flows });
}));

botRouter.post(
  '/conversations/:id/start',
  wrap(async (req, res) => {
    const id = idOr400(req, res);

    if (!id) {
      return;
    }

    const body = startSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const state = await botService.start(
      id,
      req.authUser!,
      body.data.flowId
    );

    res.status(201).json({ state });
  })
);

botRouter.get(
  '/conversations/:id/state',
  wrap(async (req, res) => {
    const id = idOr400(req, res);

    if (!id) {
      return;
    }

    const state = await botService.getState(
      id,
      req.authUser!
    );

    res.json({ state });
  })
);

botRouter.post(
  '/conversations/:id/respond',
  wrap(async (req, res) => {
    const id = idOr400(req, res);

    if (!id) {
      return;
    }

    const body = responseSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos'
      });

      return;
    }

    const state = await botService.respond(
      id,
      req.authUser!,
      body.data
    );

    res.json({ state });
  })
);