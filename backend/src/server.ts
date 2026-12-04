import { app } from "./app.js";
import { getDb, closeDb } from "./infrastructure/persistence/sql/database.js";
import { ENV } from "./config/env.js";
import { startDiscoveryScheduler, stopDiscoveryScheduler } from "./modules/discovery/scheduler.js";

async function startServer() {
  try {
    console.log("[Server] Initializing AgencyOS Express API Server...");
    // Fail closed: refuse to serve without a working database (DATABASE_URL).
    const db = await getDb();
    console.log(`[Database] Connected (${db.kind === "pg" ? "Postgres" : "PGlite local"})`);

    console.log(`[Server] Config: PORT=${ENV.PORT}, X_ZOHO_CATALYST_LISTEN_PORT=${process.env.X_ZOHO_CATALYST_LISTEN_PORT}, NODE_ENV=${ENV.NODE_ENV}`);
    const server = app.listen(ENV.PORT, "0.0.0.0", () => {
      console.log(`[Server] AgencyOS REST API running on port ${ENV.PORT} [${ENV.NODE_ENV}] (bound to 0.0.0.0)`);
      console.log(`[Server] Health check available at: http://localhost:${ENV.PORT}/health`);
    });
    if (startDiscoveryScheduler()) console.log("[Discovery] Daily discovery scheduler started (checks every 10 minutes)");

    const gracefulShutdown = async (signal: string) => {
      console.log(`[Server] Received ${signal}. Closing HTTP server and database connections...`);
      stopDiscoveryScheduler();
      server.close(async () => {
        await closeDb().catch(() => undefined);
        console.log("[Server] HTTP server closed.");
        process.exit(0);
      });
    };

    process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
    process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  } catch (error) {
    console.error("[Server] Fatal startup error:", error);
    process.exit(1);
  }
}

startServer();

