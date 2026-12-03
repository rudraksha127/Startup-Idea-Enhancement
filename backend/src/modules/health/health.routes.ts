import { Router, Request, Response } from "express";
import { getDb } from "../../infrastructure/persistence/sql/database.js";

export const healthRouter = Router();

/** Reports the real result of `select 1` against the configured database. */
healthRouter.get("/", async (_req: Request, res: Response) => {
  const started = Date.now();
  let dbConnected = false;
  let provider = "unknown";
  let error: string | undefined;
  try {
    const db = await getDb();
    provider = db.kind === "pg" ? "Postgres (Supabase)" : "PGlite (local)";
    await db.query("select 1");
    dbConnected = true;
  } catch (err) {
    error = err instanceof Error ? err.name : "DatabaseError";
  }

  res.status(dbConnected ? 200 : 503).json({
    status: dbConnected ? "ok" : "degraded",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    service: "agencyos-express-api",
    version: "1.0.0",
    database: {
      provider,
      status: dbConnected ? "connected" : "disconnected",
      latencyMs: Date.now() - started,
      ...(error ? { error } : {}),
    },
  });
});
