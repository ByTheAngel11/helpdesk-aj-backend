import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { requireGuestAuth, requireVerifiedGuest } from '../../../guest/adapters/inbound/guest.routes';
import { SearchError } from '../../domain/ports/SearchPorts';
import { searchAdminService, searchService } from '../../application/search.container';

export const searchRouter = Router();
export const guestSearchRouter = Router();
const querySchema = z.object({ q: z.string().trim().min(2).max(200) }).strict();

type Handler = (req: Request, res: Response) => Promise<void>;
function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof SearchError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

searchRouter.get('/', requireAuth, wrap(async (req, res) => {
  const query = querySchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: 'Consulta de búsqueda inválida' });
    return;
  }
  const actor = req.authUser!;
  const result = await searchService.search(query.data.q, {
    id: actor.id,
    role: actor.role
  });
  res.json(result);
}));

searchRouter.post('/reindex', requireAuth, requireRole('ADMIN'), wrap(async (_req, res) => {
  const result = await searchAdminService.rebuild();
  res.status(202).json({ message: 'Reconstrucción de índices programada', ...result });
}));

guestSearchRouter.get('/', requireGuestAuth, requireVerifiedGuest, wrap(async (req, res) => {
  const query = querySchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: 'Consulta de búsqueda inválida' });
    return;
  }
  const session = req.guestSession!;
  const result = await searchService.search(query.data.q, {
    id: session.id,
    role: 'GUEST'
  });
  res.json(result);
}));
