import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { TicketUseCases } from '../../application/use-cases/TicketUseCases';
import { PrismaTicketRepository, TicketDomainError } from '../outbound/PrismaTicketRepository';
import { agentService } from "../../../agents/application/AgentService";

import { SlaAdminService } from '../../../sla/application/SlaAdminService';
import { PrismaSlaAdminRepository } from '../../../sla/adapters/outbound/PrismaSlaAdminRepository';

export const ticketRouter = Router();
const sla = new SlaAdminService(new PrismaSlaAdminRepository());
const useCases = new TicketUseCases(new PrismaTicketRepository());
const createLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const createSchema = z.object({
  categoryId: z.uuid(),
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(10).max(5000),
  orderId: z.uuid().optional()
}).strict();

const idSchema = z.uuid();
const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res, next)).catch(next); };

const duplicateSchema = z.object({
  categoryId: z.uuid(),
  orderId: z.uuid().optional()
}).strict();

const manualCreateSchema = createSchema.extend({
  customerId: z.uuid()
}).strict();

const manualDuplicateSchema = duplicateSchema.extend({
  customerId: z.uuid()
}).strict();

// El middleware resuelve la sesión activa en PostgreSQL en cada solicitud.
ticketRouter.use(requireAuth);

ticketRouter.get('/categories', wrap(async (_req, res) => {
  res.json({ categories: await useCases.listCategories() });
}));

ticketRouter.post('/', requireRole('CUSTOMER'), createLimiter, wrap(async (req, res) => {
  const body = createSchema.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(body.error) }); return; }
  try {
    const ticket = await useCases.create({ ...body.data, customerId: req.authUser!.id });
    res.status(201).json({ ticket });
  }
   catch (error) {
    if (error instanceof TicketDomainError) {
      res.status(error.statusCode).json({ error: error.message }); return;
    }
    throw error;
  }

  try {
    await agentService.dispatch();
  } catch (error) {
    console.error("Asignación automática pendiente:", error);
  }
}));

ticketRouter.post(
  '/manual',
  requireRole('AGENT', 'ADMIN'),
  createLimiter,
  wrap(async (req, res) => {
    const body = manualCreateSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({
        error: 'Datos inválidos',
        details: z.flattenError(body.error)
      });
      return;
    }

    try {
      const result = await useCases.createManual({
        ...body.data,
        actorUserId: req.authUser!.id
      });

      res.status(201).json(result);
    } catch (error) {
      if (error instanceof TicketDomainError) {
        res.status(error.statusCode).json({
          error: error.message
        });
        return;
      }

      throw error;
    }

    try {
      await agentService.dispatch();
    } catch (error) {
      console.error('Asignación automática pendiente:', error);
    }
  })
);

ticketRouter.get('/', wrap(async (req, res) => {
  const { id, role } = req.authUser!;
  res.json({ tickets: await useCases.list(id, role) });
}));

ticketRouter.get(
  '/duplicates',
  requireRole('CUSTOMER'),
  wrap(async (req, res) => {
    const query = duplicateSchema.safeParse(req.query);

    if (!query.success) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }

    try {
      const result = await useCases.findDuplicates({
        ...query.data,
        customerId: req.authUser!.id
      });

      res.json(result);
    } catch (error) {
      if (error instanceof TicketDomainError) {
        res.status(error.statusCode).json({
          error: error.message
        });
        return;
      }

      throw error;
    }
  })
);

ticketRouter.get(
  '/manual/duplicates',
  requireRole('AGENT', 'ADMIN'),
  wrap(async (req, res) => {
    const query = manualDuplicateSchema.safeParse(req.query);

    if (!query.success) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }

    try {
      const result = await useCases.findDuplicates(query.data);
      res.json(result);
    } catch (error) {
      if (error instanceof TicketDomainError) {
        res.status(error.statusCode).json({
          error: error.message
        });
        return;
      }

      throw error;
    }
  })
);

ticketRouter.get('/:id/sla', wrap(async (req, res) => {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'ID inválido' });
    return;
  }

  const { id, role } = req.authUser!;
  const ticket = await useCases.get(parsed.data, id, role);
  if (!ticket) {
    res.status(404).json({ error: 'Ticket no encontrado' });
    return;
  }

  res.json({ cycles: await sla.listCycles(ticket.id) });
}));

ticketRouter.get('/:id', wrap(async (req, res) => {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) { res.status(400).json({ error: 'ID inválido' }); return; }
  const { id, role } = req.authUser!;
  const ticket = await useCases.get(parsed.data, id, role);
  if (!ticket) { res.status(404).json({ error: 'Ticket no encontrado' }); return; }
  res.json({ ticket });
}));
