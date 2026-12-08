import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { CategoryUseCases } from '../../application/use-cases/CategoryUseCases';
import { CATEGORY_PRIORITIES, CategoryError } from '../../domain/ports/CategoryRepository';
import { PrismaCategoryRepository } from '../outbound/PrismaCategoryRepository';

export const categoryRouter = Router();
const useCases = new CategoryUseCases(new PrismaCategoryRepository());

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  defaultPriority: z.enum(CATEGORY_PRIORITIES),
  requiresOrder: z.boolean()
}).strict();

const updateSchema = createSchema.partial();
const idSchema = z.uuid();

type Handler = (req: Request, res: Response) => Promise<void>;

function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(error => {
      if (error instanceof CategoryError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

function idOr400(req: Request, res: Response): string | null {
  const parsed = idSchema.safeParse(req.params.id);
  if (!parsed.success) {
    res.status(400).json({ error: 'ID inválido' });
    return null;
  }
  return parsed.data;
}

categoryRouter.use(requireAuth, requireRole('ADMIN'));

categoryRouter.get('/', wrap(async (_req, res) => {
  res.json({ categories: await useCases.list() });
}));

categoryRouter.post('/', wrap(async (req, res) => {
  const body = createSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({
      error: 'Datos inválidos',
      details: z.flattenError(body.error)
    });
    return;
  }

  const category = await useCases.create(body.data, req.authUser!.id);
  res.status(201).json({ category });
}));

categoryRouter.patch('/:id', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const body = updateSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({
      error: 'Datos inválidos',
      details: z.flattenError(body.error)
    });
    return;
  }

  const category = await useCases.update(id, body.data, req.authUser!.id);
  res.json({ category });
}));

categoryRouter.patch('/:id/deactivate', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const category = await useCases.deactivate(id, req.authUser!.id);
  res.json({ category });
}));
