import {
  Router,
  type Request,
  type Response,
  type NextFunction
} from 'express';
import { z } from 'zod';
import { requireAuth } from '../../../auth/adapters/inbound/auth.routes';
import {
  NotificationService,
  NotificationError
} from '../../application/NotificationService';
import { PrismaNotificationRepository } from '../outbound/PrismaNotificationRepository';
import { publishNotificationUpdates } from '../../../../infrastructure/realtime/notification-updates';

export const notificationRouter = Router();

const service = new NotificationService(
  new PrismaNotificationRepository()
);

const wrap = (
  fn: (req: Request, res: Response) => Promise<void>
) => (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  Promise.resolve(fn(req, res)).catch(error => {
    if (error instanceof NotificationError) {
      res.status(error.statusCode).json({
        error: error.message
      });
      return;
    }

    next(error);
  });
};

notificationRouter.use(requireAuth);

notificationRouter.get(
  '/',
  wrap(async (req, res) => {
    const result = await service.list(req.authUser!.id);
    res.json(result);
  })
);

notificationRouter.patch(
  '/:id/read',
  wrap(async (req, res) => {
    const parsed = z.uuid().safeParse(req.params.id);

    if (!parsed.success) {
      res.status(400).json({
        error: 'ID inválido'
      });
      return;
    }

    const notification = await service.markAsRead(
      parsed.data,
      req.authUser!.id
    );

    await publishNotificationUpdates([req.authUser!.id]);

    res.json({ notification });
  })
);