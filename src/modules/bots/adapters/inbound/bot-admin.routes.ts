import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { BotAdminService } from '../../application/BotAdminService';
import { BotAdminError } from '../../domain/ports/BotAdminRepository';
import { PrismaBotAdminRepository } from '../outbound/PrismaBotAdminRepository';

export const botAdminRouter = Router();
const service = new BotAdminService(new PrismaBotAdminRepository());
const idSchema = z.uuid();
const createSchema = z.object({ name: z.string().trim().min(3).max(120) }).strict();
const statusSchema = z.object({ isActive: z.boolean() }).strict();
const graphSchema = z.object({
  nodes: z.array(z.object({
    key: z.string().trim().min(1).max(60),
    nodeType: z.enum(['MESSAGE', 'CHOICE', 'TEXT_INPUT', 'END', 'HANDOFF']),
    content: z.string().trim().min(1).max(5000),
    isStart: z.boolean(),
    options: z.array(z.object({
      key: z.string().trim().min(1).max(60),
      label: z.string().trim().min(1).max(160),
      nextKey: z.string().trim().min(1).max(60).nullable(),
      sortOrder: z.number().int().min(0).max(1000)
    }).strict()).max(100)
  }).strict()).min(2).max(100)
}).strict();

type Handler = (req: Request, res: Response) => Promise<void>;
function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof BotAdminError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

function parseId(req: Request, res: Response): string | null {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'ID inválido' });
    return null;
  }
  return parsed.data;
}

botAdminRouter.use(requireAuth, requireRole('ADMIN'));

botAdminRouter.get('/flows', wrap(async (_req, res) => {
  res.json({ flows: await service.list() });
}));

botAdminRouter.post('/flows', wrap(async (req, res) => {
  const body = createSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  res.status(201).json({ flow: await service.create(body.data.name, req.authUser!.id) });
}));

botAdminRouter.get('/flows/:id', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const flow = await service.get(id);
  if (!flow) {
    res.status(404).json({ error: 'Flujo no encontrado' });
    return;
  }
  res.json({ flow });
}));

botAdminRouter.post('/flows/:id/versions', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  res.status(201).json({ version: await service.createDraft(id, req.authUser!.id) });
}));

botAdminRouter.put('/versions/:id/nodes', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const body = graphSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Estructura del flujo inválida', details: z.flattenError(body.error) });
    return;
  }
  const version = await service.saveDraft(id, body.data.nodes, req.authUser!.id);
  res.json({ version });
}));

botAdminRouter.post('/versions/:id/publish', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  res.json({ version: await service.publish(id, req.authUser!.id) });
}));

botAdminRouter.patch('/flows/:id/status', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const body = statusSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  res.json({ flow: await service.setActive(id, body.data.isActive, req.authUser!.id) });
}));
