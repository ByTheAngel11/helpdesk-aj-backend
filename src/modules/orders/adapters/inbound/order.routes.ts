import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { requireGuestAuth, requireVerifiedGuest } from '../../../guest/adapters/inbound/guest.routes';
import { OrderService } from '../../application/OrderService';
import { OrderError } from '../../domain/ports/OrderRepository';
import { PrismaOrderRepository } from '../outbound/PrismaOrderRepository';

export const productRouter = Router();
export const orderRouter = Router();
export const guestOrderRouter = Router();
const service = new OrderService(new PrismaOrderRepository());
const codeSchema = z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9-]+$/);

type Handler = (req: Request, res: Response) => Promise<void>;
function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(error => {
      if (error instanceof OrderError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

productRouter.get('/', wrap(async (_req, res) => {
  res.json({ products: await service.listProducts() });
}));

orderRouter.use(requireAuth, requireRole('CUSTOMER'));
orderRouter.get('/', wrap(async (req, res) => {
  res.json({ orders: await service.list({ id: req.authUser!.id, role: 'CUSTOMER' }) });
}));
orderRouter.get('/:code', wrap(async (req, res) => {
  const code = codeSchema.safeParse(req.params.code);
  if (!code.success) {
    res.status(400).json({ error: 'Código de pedido inválido' });
    return;
  }
  const order = await service.getByCode(code.data, { id: req.authUser!.id, role: 'CUSTOMER' });
  res.json({ order });
}));

guestOrderRouter.use(requireGuestAuth, requireVerifiedGuest);
guestOrderRouter.get('/', wrap(async (req, res) => {
  const session = req.guestSession!;
  res.json({
    orders: await service.list({
      id: session.id,
      role: 'GUEST',
      email: session.email!,
      verified: true
    })
  });
}));
guestOrderRouter.get('/:code', wrap(async (req, res) => {
  const code = codeSchema.safeParse(req.params.code);
  if (!code.success) {
    res.status(400).json({ error: 'Código de pedido inválido' });
    return;
  }
  const session = req.guestSession!;
  const order = await service.getByCode(code.data, {
    id: session.id,
    role: 'GUEST',
    email: session.email!,
    verified: true
  });
  res.json({ order });
}));
