import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { ENV } from "../config/env.js";
import { HttpError } from "../common/http-error.js";

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  next: NextFunction
) {
  const reqId = req.id || "unknown";

  // Handle Zod Schema Validation Errors
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: "Validation failed",
      // The first problem in plain words, for the UI to show.
      message: err.issues[0] ? `${err.issues[0].path.join(".") || "body"}: ${err.issues[0].message}` : undefined,
      requestId: reqId,
      details: err.format(),
    });
  }

  // Handle Database Validation Errors
  if (err.name === "ValidationError" || err.name === "CatalystError") {
    return res.status(400).json({
      error: "Database validation failed",
      requestId: reqId,
      message: err.message,
    });
  }

  // Expected client errors (HttpError 4xx) are part of normal operation, not server faults.
  if (err instanceof HttpError && err.status < 500) {
    return res.status(err.status).json({ ...err.details, error: err.message, code: err.code, requestId: reqId });
  }

  // Deliberate server-side refusals (e.g. 501 not implemented, 503 not configured) keep their code.
  if (err instanceof HttpError) {
    if (err.status !== 501) console.error(`[Error] [${reqId}] ${err.status} ${err.code ?? ""}: ${err.message}`);
    return res.status(err.status).json({ ...err.details, error: err.message, code: err.code, requestId: reqId });
  }

  console.error(`[Error] [${reqId}] Unhandled server exception:`, err);

  const statusCode = err.status || err.statusCode || 500;
  const response: Record<string, any> = {
    error: err.message || "Internal Server Error",
    requestId: reqId,
  };

  if (ENV.NODE_ENV === "development") {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
}

