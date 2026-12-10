import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../../../auth/adapters/inbound/auth.routes';
import { ConversationUseCases } from '../../application/use-cases/ConversationUseCases';
import { ConversationError } from '../../domain/ports/ConversationRepository';
import { PrismaConversationRepository } from '../outbound/PrismaConversationRepository';
import { TicketUseCases } from '../../../tickets/application/use-cases/TicketUseCases';
import { PrismaTicketRepository, TicketDomainError } from '../../../tickets/adapters/outbound/PrismaTicketRepository';
import { agentService } from '../../../agents/application/AgentService';
import { publishConversationMessage } from '../../../../infrastructure/realtime/message-publisher';
import { publishNotificationUpdates } from '../../../../infrastructure/realtime/notification-updates';

export const conversationRouter = Router();
const useCases = new ConversationUseCases(new PrismaConversationRepository());
const ticketUseCases = new TicketUseCases(new PrismaTicketRepository());
const idSchema = z.uuid();
const createSchema = z.object({}).strict();
const messagePageSchema = z.object({
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().int().min(1).max(100)).optional(),
  afterId: z.uuid().optional()
}).strict();

const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  clientMessageId: z.string().trim().min(1).max(100)
}).strict();

const escalationSchema = z.object({
  categoryId: z.uuid(),
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(10).max(5000),
  orderId: z.uuid().optional()
}).strict();

type Handler = (req: Request, res: Response) => Promise<void>;

function wrap(handler: Handler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res).catch(error => {
      if (error instanceof ConversationError || error instanceof TicketDomainError) {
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

conversationRouter.use(requireAuth);

conversationRouter.post('/', requireRole('CUSTOMER'), wrap(async (req, res) => {
  const body = createSchema.safeParse(req.body ?? {});
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(body.error) });
    return;
  }

  const conversation = await useCases.create(req.authUser!);
  res.status(201).json({ conversation });
}));

conversationRouter.get('/', wrap(async (req, res) => {
  const conversations = await useCases.list(req.authUser!);
  res.json({ conversations });
}));

conversationRouter.get('/:id', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const conversation = await useCases.get(id, req.authUser!);
  res.json({ conversation });
}));

conversationRouter.get('/:id/messages', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const query = messagePageSchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(query.error) });
    return;
  }

  const result = await useCases.getMessages(id, req.authUser!, {
    limit: query.data.limit ?? 50,
    afterId: query.data.afterId
  });
  res.json(result);
}));

conversationRouter.post('/:id/messages', wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const body = sendMessageSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(body.error) });
    return;
  }

  const result = await useCases.sendMessage(id, req.authUser!, body.data);
  if (result.created) {
    await publishConversationMessage(result.message);
    if (result.notificationRecipientIds.length) {
      await publishNotificationUpdates(result.notificationRecipientIds);
    }
  }

  const { notificationRecipientIds: _recipientIds, ...response } = result;
  res.status(result.created ? 201 : 200).json(response);
}));

conversationRouter.post('/:id/escalate', requireRole('CUSTOMER'), wrap(async (req, res) => {
  const id = idOr400(req, res);
  if (!id) {
    return;
  }

  const body = escalationSchema.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: 'Datos inválidos', details: z.flattenError(body.error) });
    return;
  }

  const customerId = req.authUser!.id;
  const result = await ticketUseCases.escalate({ ...body.data, customerId, conversationId: id });
  if (result.created) {
    try {
      await agentService.dispatch();
      result.ticket = await ticketUseCases.get(result.ticket.id, customerId, 'CUSTOMER') ?? result.ticket;
    } catch (error) {
      console.error('Asignación automática pendiente:', error);
    }
  }

  res.status(result.created ? 201 : 200).json(result);
}));
