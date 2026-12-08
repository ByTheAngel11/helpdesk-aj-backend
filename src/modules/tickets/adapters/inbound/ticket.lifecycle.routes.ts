import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { ticketLifecycleService, LifecycleError } from '../../application/TicketLifecycleService';

export const ticketLifecycleRouter = Router();
ticketLifecycleRouter.use(requireAuth);
const idSchema = z.uuid();
const reasonSchema = z.object({ reason: z.string().trim().min(5).max(1000) }).strict();
const resolutionSchema = z.object({ resolutionText: z.string().trim().min(10).max(5000) }).strict();
const transferSchema = z.object({ toAgentId: z.uuid(), reason: z.string().trim().min(5).max(1000) }).strict();
const prioritySchema = z.object({
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
}).strict();
const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(error => {
      if (error instanceof LifecycleError) { res.status(error.statusCode).json({ error: error.message }); return; }
      next(error);
    });
  };
const idOr400 = (req: Request, res: Response) => {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) { res.status(400).json({ error: 'ID inválido' }); return null; }
  return parsed.data;
};

const assignmentSchema = z.object({
  toAgentId: z.uuid(),
  reason: z.string().trim().min(5).max(1000).optional()
}).strict();

ticketLifecycleRouter.patch('/:id/start', requireRole('AGENT', 'ADMIN'), wrap(async (req, res) => {
  const id = idOr400(req, res); if (!id) return;
  res.json({ ticket: await ticketLifecycleService.start(id, req.authUser!) });
}));

ticketLifecycleRouter.patch('/:id/resolve', requireRole('AGENT', 'ADMIN'), wrap(async (req, res) => {
  const id = idOr400(req, res); if (!id) return;
  const body = resolutionSchema.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  res.json({ ticket: await ticketLifecycleService.resolve(id, req.authUser!, body.data.resolutionText) });
}));

ticketLifecycleRouter.patch('/:id/reopen', requireRole('CUSTOMER'), wrap(async (req, res) => {
  const id = idOr400(req, res); if (!id) return;
  const body = reasonSchema.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  res.json({ ticket: await ticketLifecycleService.reopen(id, req.authUser!, body.data.reason) });
}));

ticketLifecycleRouter.post('/:id/transfer', requireRole('AGENT', 'ADMIN'), wrap(async (req, res) => {
  const id = idOr400(req, res); if (!id) return;
  const body = transferSchema.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  res.json({ ticket: await ticketLifecycleService.transfer(id, req.authUser!, body.data.toAgentId, body.data.reason) });
}));

ticketLifecycleRouter.get('/:id/history', wrap(async (req, res) => {
  const id = idOr400(req, res); if (!id) return;
  res.json({ history: await ticketLifecycleService.history(id, req.authUser!) });
}));

ticketLifecycleRouter.patch(
  '/:id/priority',
  requireRole('AGENT', 'ADMIN'),
  wrap(async (req, res) => {
    const id = idOr400(req, res);

    if (!id) {
      return;
    }

    const body = prioritySchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }

    const ticket = await ticketLifecycleService.changePriority(
      id,
      req.authUser!,
      body.data.priority
    );

    res.json({ ticket });
  })
);

ticketLifecycleRouter.post(
  '/:id/assign',
  requireRole('ADMIN'),
  wrap(async (req, res) => {
    const id = idOr400(req, res);

    if (!id) {
      return;
    }

    const body = assignmentSchema.safeParse(req.body);

    if (!body.success) {
      res.status(400).json({ error: 'Datos inválidos' });
      return;
    }

    const ticket = await ticketLifecycleService.assign(
      id,
      req.authUser!,
      body.data.toAgentId,
      body.data.reason
    );

    res.json({ ticket });
  })
);