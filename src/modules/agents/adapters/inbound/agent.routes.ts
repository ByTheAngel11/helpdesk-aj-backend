import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { agentService } from '../../application/AgentService';
import { AgentError } from '../outbound/PrismaAgentRepository';

export const agentRouter = Router();
const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next); };

agentRouter.use(requireAuth);

// ADMIN visualiza agentes y carga actual; AGENT solo actualiza su propia disponibilidad.
agentRouter.get('/', requireRole('ADMIN'), wrap(async (_req, res) => {
  res.json({ agents: await agentService.list() });
}));

agentRouter.get(
  '/me/availability',
  requireRole('ADMIN', 'AGENT'),
  wrap(async (req, res) => {
    try {
      const agent = await agentService.getAvailability(
        req.authUser!.id
      );

      res.json({ agent });
    } catch (error) {
      if (error instanceof AgentError) {
        res.status(error.statusCode).json({
          error: error.message
        });

        return;
      }

      throw error;
    }
  })
);

agentRouter.patch('/me/availability', requireRole('ADMIN', 'AGENT'), wrap(async (req, res) => {
  const body = z.object({ availability: z.enum(['AVAILABLE', 'BUSY', 'OFFLINE']) }).strict().safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  try {
    const agent = await agentService.changeAvailability(req.authUser!.id, body.data.availability);
    // Si hay nuevos agentes disponibles, procesar la cola de tickets pendientes.
    const dispatch = body.data.availability === 'AVAILABLE' ? await agentService.dispatch() : null;
    res.json({ agent, dispatch });
  } catch (e) {
    if (e instanceof AgentError) { res.status(e.statusCode).json({ error: e.message }); return; }
    throw e;
  }
}));

// Permite recuperar una cola pendiente tras reinicios o cuando entran nuevos tickets.
agentRouter.post('/dispatch', requireRole('ADMIN'), wrap(async (req, res) => {
  const body = z.object({ limit: z.number().int().min(1).max(200).optional() }).strict().safeParse(req.body ?? {});
  if (!body.success) { res.status(400).json({ error: 'Datos inválidos' }); return; }
  res.json(await agentService.dispatch(body.data.limit));
}));
