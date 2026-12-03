
import "dotenv/config";
import { createServer } from "node:http";

import { app } from "./infrastructure/http/app";
import { createSocketServer } from "./infrastructure/realtime/socket";
import {
  connectDatabase,
  disconnectDatabase
} from "./infrastructure/database/prisma";

const PORT = Number(process.env.PORT || 3000);

async function bootstrap(): Promise<void> {
  await connectDatabase();

  const httpServer = createServer(app);
  const io = createSocketServer(httpServer);

  httpServer.listen(PORT, () => {
    console.log(`Helpdesk AJ ejecutándose en http://localhost:${PORT}`);
  });

  async function shutdown(): Promise<void> {
    io.close();
    httpServer.close();
    await disconnectDatabase();
    process.exit(0);
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

bootstrap().catch((error) => {
  console.error("Error al iniciar Helpdesk AJ:", error);
  process.exit(1);
});
