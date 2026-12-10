import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { authRouter } from "../../modules/auth/adapters/inbound/auth.routes";
import { ticketRouter } from "../../modules/tickets/adapters/inbound/ticket.routes";
import { agentRouter } from "../../modules/agents/adapters/inbound/agent.routes";
import { ticketLifecycleRouter } from "../../modules/tickets/adapters/inbound/ticket.lifecycle.routes";
import { categoryRouter } from '../../modules/categories/adapters/inbound/category.routes';
import { userRouter } from '../../modules/users/adapters/inbound/user.routes';
import { conversationRouter } from '../../modules/conversations/adapters/inbound/conversation.routes';
import { errorHandler } from './error-handler';
import { botRouter } from '../../modules/bots/adapters/inbound/bot.routes';
import {
  notificationRouter
} from '../../modules/notifications/adapters/inbound/notification.routes';
import { guestRouter } from '../../modules/guest/adapters/inbound/guest.routes';
import { productRouter, orderRouter, guestOrderRouter } from '../../modules/orders/adapters/inbound/order.routes';
import { botAdminRouter } from '../../modules/bots/adapters/inbound/bot-admin.routes';
import { slaAdminRouter } from '../../modules/sla/adapters/inbound/sla-admin.routes';
import { searchRouter, guestSearchRouter } from '../../modules/search/adapters/inbound/search.routes';
import { attachmentRouter, guestAttachmentRouter } from '../../modules/attachments/adapters/inbound/attachment.routes';
import { knowledgeRouter } from '../../modules/knowledge/adapters/inbound/knowledge.routes';
export const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5500",
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

app.use(cookieParser());

const allowedOrigins = new Set(
  (process.env.FRONTEND_URL || 'http://localhost:5500')
    .split(',')
    .map(value => {
      try { return new URL(value.trim()).origin; } catch { return ''; }
    })
    .filter(Boolean)
);

app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }

  const origin = req.get('origin');
  if (origin) {
    if (!allowedOrigins.has(origin)) {
      res.status(403).json({ error: 'Origen no autorizado' });
      return;
    }
    next();
    return;
  }

  if (process.env.NODE_ENV === 'production') {
    const referer = req.get('referer');
    let refererOrigin = '';
    try { refererOrigin = referer ? new URL(referer).origin : ''; } catch {}
    if (!refererOrigin || !allowedOrigins.has(refererOrigin)) {
      res.status(403).json({ error: 'Origen no autorizado' });
      return;
    }
  }

  next();
});
app.use("/api/auth", authRouter);
app.use("/api/tickets", ticketRouter);
app.use("/api/tickets", ticketLifecycleRouter);
app.use("/api/agents", agentRouter);
app.use('/api/categories', categoryRouter);
app.use('/api/users', userRouter);
app.use('/api/conversations', conversationRouter);
app.use('/api/bot/admin', botAdminRouter);
app.use('/api/bot', botRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/guest', guestRouter);
app.use('/api/products', productRouter);
app.use('/api/orders', orderRouter);
app.use('/api/guest/orders', guestOrderRouter);
app.use('/api/sla/admin', slaAdminRouter);
app.use('/api/search', searchRouter);
app.use('/api/guest/search', guestSearchRouter);
app.use('/api/attachments', attachmentRouter);
app.use('/api/guest/attachments', guestAttachmentRouter);
app.use('/api/knowledge', knowledgeRouter);

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "helpdesk-aj-backend"
  });
});

app.use((_req, res) => {
  res.status(404).json({
    error: 'Ruta no encontrada'
  });
});

app.use(errorHandler);
