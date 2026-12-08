import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { UserUseCases } from '../../application/use-cases/UserUseCases';
import { UserError } from '../../domain/ports/UserRepository';
import { PrismaUserRepository } from '../outbound/PrismaUserRepository';

export const userRouter = Router();
const useCases = new UserUseCases(new PrismaUserRepository());

const updateSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  email: z.string().trim().max(254).pipe(z.email()).optional()
}).strict();
const registerAgentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(12).max(128)
}).strict();
const statusSchema = z.object({
  isActive: z.boolean()
}).strict();
const idSchema = z.uuid();

type Handler = (req: Request, res: Response) => Promise<void>;

function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(error => {
      if (error instanceof UserError) {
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

userRouter.use(requireAuth, requireRole('ADMIN'));

userRouter.get('/', wrap(async (_req, res) => {
  res.json({ users: await useCases.list() });
}));

userRouter.post('/agents', wrap(async (req, res) => {
  const body = registerAgentSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({
      error: 'Datos inválidos',
      details: z.flattenError(body.error)
    });
    return;
  }

  const user = await useCases.registerAgent(body.data, req.authUser!.id);
  res.status(201).json({ user });
}));

userRouter.get('/:id', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const user = await useCases.get(id);
  res.json({ user });
}));

userRouter.patch('/:id', wrap(async (req, res) => {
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

  const user = await useCases.update(id, body.data, req.authUser!.id);
  res.json({ user });
}));

userRouter.patch('/:id/status', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const body = statusSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({
      error: 'Datos inválidos',
      details: z.flattenError(body.error)
    });
    return;
  }

  const user = await useCases.setActive(id, body.data.isActive, req.authUser!.id);
  res.json({ user });
}));
