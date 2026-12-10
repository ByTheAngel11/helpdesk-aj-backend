import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { SlaAdminService } from '../../application/SlaAdminService';
import { SlaAdminError } from '../../domain/ports/SlaAdminRepository';
import { PrismaSlaAdminRepository } from '../outbound/PrismaSlaAdminRepository';

export const slaAdminRouter = Router();
const service = new SlaAdminService(new PrismaSlaAdminRepository());
const prioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const policySchema = z.object({
  firstResponseMinutes: z.number().int().min(1).max(100000),
  resolutionMinutes: z.number().int().min(1).max(100000)
}).strict();
const hoursSchema = z.object({
  hours: z.array(z.object({
    weekday: z.number().int().min(1).max(7),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    isActive: z.boolean()
  }).strict()).max(7)
}).strict();
const settingsSchema = z.object({ timezone: z.string().trim().min(1).max(80) }).strict();
const idSchema = z.uuid();

type Handler = (req: Request, res: Response) => Promise<void>;
function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof SlaAdminError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

slaAdminRouter.use(requireAuth, requireRole('ADMIN'));

slaAdminRouter.get('/policies', wrap(async (_req, res) => {
  res.json({ policies: await service.listPolicies() });
}));

slaAdminRouter.patch('/policies/:priority', wrap(async (req, res) => {
  const priority = prioritySchema.safeParse(req.params.priority);
  const body = policySchema.safeParse(req.body);
  if (!priority.success || !body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  const policy = await service.updatePolicy(priority.data, body.data, req.authUser!.id);
  res.json({ policy });
}));

slaAdminRouter.get('/business-hours', wrap(async (_req, res) => {
  res.json({ hours: await service.listBusinessHours() });
}));

slaAdminRouter.put('/business-hours', wrap(async (req, res) => {
  const body = hoursSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(body.error) });
    return;
  }
  const hours = await service.replaceBusinessHours(body.data.hours, req.authUser!.id);
  res.json({ hours });
}));

slaAdminRouter.get('/settings', wrap(async (_req, res) => {
  res.json({ settings: await service.getSettings() });
}));

slaAdminRouter.patch('/settings', wrap(async (req, res) => {
  const body = settingsSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  const settings = await service.updateTimezone(body.data.timezone, req.authUser!.id);
  res.json({ settings });
}));

slaAdminRouter.get('/cycles', wrap(async (req, res) => {
  const ticketId = req.query.ticketId === undefined
    ? undefined
    : idSchema.safeParse(req.query.ticketId);
  if (ticketId && !ticketId.success) {
    res.status(400).json({ error: 'ID de ticket inválido' });
    return;
  }
  res.json({ cycles: await service.listCycles(ticketId?.data) });
}));
