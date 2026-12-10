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
export const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5500",
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

app.use(cookieParser());
app.use("/api/auth", authRouter);
app.use("/api/tickets", ticketRouter);
app.use("/api/tickets", ticketLifecycleRouter);
app.use("/api/agents", agentRouter);
app.use('/api/categories', categoryRouter);
app.use('/api/users', userRouter);
app.use('/api/conversations', conversationRouter);
app.use('/api/bot', botRouter);
app.use('/api/notifications', notificationRouter);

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
