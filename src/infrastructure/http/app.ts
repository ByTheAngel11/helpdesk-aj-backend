
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { authRouter } from "../../modules/auth/adapters/inbound/auth.routes";

export const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || "http://localhost:5500",
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));

app.use(cookieParser());
app.use("/api/auth", authRouter);

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "helpdesk-aj-backend"
  });
});
