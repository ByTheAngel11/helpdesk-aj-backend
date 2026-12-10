import "dotenv/config";
import { createServer } from "node:http";

import { app } from "./infrastructure/http/app";
import { createSocketServer } from "./infrastructure/realtime/socket";
import {
  connectDatabase,
  disconnectDatabase
} from "./infrastructure/database/prisma";
import { slaScheduler } from "./modules/sla/application/SlaScheduler";
import { EmailDeliveryWorker } from './infrastructure/email/EmailDeliveryWorker';
import { NodemailerAdapter } from './infrastructure/email/NodemailerAdapter';
import { PrismaEmailDeliveryRepository } from './modules/notifications/adapters/outbound/PrismaEmailDeliveryRepository';
import { searchWorker } from './modules/search/application/search.container';

const PORT = Number(process.env.PORT || 3000);

async function bootstrap(): Promise<void> {
  await connectDatabase();

  const httpServer = createServer(app);
  const io = createSocketServer(httpServer);

  slaScheduler.start();
  const searchEnabled = Boolean(process.env.ELASTICSEARCH_URL);
  if (searchEnabled) searchWorker.start();

  const emailWorker = process.env.SMTP_HOST
    ? new EmailDeliveryWorker(
        new PrismaEmailDeliveryRepository(),
        new NodemailerAdapter()
      )
    : null;
  emailWorker?.start();

  httpServer.listen(PORT, () => {
    console.log(`Helpdesk AJ ejecutándose en http://localhost:${PORT}`);
  });

  let shuttingDown = false;

  async function shutdown(): Promise<void> {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

    console.log("Deteniendo Helpdesk AJ...");

    try {
      slaScheduler.stop();
      if (searchEnabled) searchWorker.stop();
      emailWorker?.stop();

      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });

      await disconnectDatabase();

      console.log("Helpdesk AJ detenido correctamente.");
      process.exit(0);
    } catch (error) {
      console.error("Error al detener Helpdesk AJ:", error);
      process.exit(1);
    }
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

bootstrap().catch((error) => {
  console.error("Error al iniciar Helpdesk AJ:", error);
  process.exit(1);
});
