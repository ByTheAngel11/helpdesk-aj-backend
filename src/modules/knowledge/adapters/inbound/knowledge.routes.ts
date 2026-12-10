import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { KnowledgeService } from '../../application/KnowledgeService';
import { KnowledgeError } from '../../domain/ports/KnowledgeRepository';
import { PrismaKnowledgeRepository } from '../outbound/PrismaKnowledgeRepository';

export const knowledgeRouter = Router();
const service = new KnowledgeService(new PrismaKnowledgeRepository());
const idSchema = z.uuid();
const articleSchema = z.object({
  title: z.string().trim().min(3).max(200),
  content: z.string().trim().min(20).max(20000)
}).strict();
const statusSchema = z.object({ isActive: z.boolean() }).strict();

function wrap(handler: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof KnowledgeError) {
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

knowledgeRouter.use(requireAuth);

knowledgeRouter.get('/', wrap(async (req, res) => {
  res.json({ articles: await service.list(req.authUser!.role === 'ADMIN') });
}));

knowledgeRouter.get('/:id', wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const article = await service.get(id, req.authUser!.role === 'ADMIN');
  if (!article) {
    res.status(404).json({ error: 'Artículo no encontrado' });
    return;
  }
  res.json({ article });
}));

knowledgeRouter.post('/', requireRole('ADMIN'), wrap(async (req, res) => {
  const body = articleSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  const article = await service.create(body.data, req.authUser!.id);
  res.status(201).json({ article });
}));

knowledgeRouter.patch('/:id', requireRole('ADMIN'), wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const body = articleSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  const article = await service.update(id, body.data, req.authUser!.id);
  res.json({ article });
}));

knowledgeRouter.patch('/:id/status', requireRole('ADMIN'), wrap(async (req, res) => {
  const id = parseId(req, res);
  if (!id) return;
  const body = statusSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos' });
    return;
  }
  const article = await service.setActive(id, body.data.isActive, req.authUser!.id);
  res.json({ article });
}));
