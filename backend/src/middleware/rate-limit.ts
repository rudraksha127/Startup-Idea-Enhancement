import type { Request } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

/** Signed-in requests count against the user; anonymous ones against the client address. */
export function generalRateLimitKey(req: Pick<Request, "ip"> & { user?: { userId?: string } }): string {
  return req.user?.userId ? `user:${req.user.userId}` : `ip:${ipKeyGenerator(req.ip ?? "")}`;
}

/**
 * General API rate limiter — applied to all /api/v1/* routes.
 * 300 requests per minute per signed-in user (one person opening pages quickly makes several
 * calls per page), or per IP for anonymous requests.
 */
export const generalRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300,
  keyGenerator: (req) => generalRateLimitKey(req),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many requests",
    message: "Rate limit exceeded. Please retry after 60 seconds.",
    retryAfter: 60,
  },
  skip: (req) => {
    // Skip rate limiting for health checks
    return req.path === "/api/v1/health" || req.path === "/health";
  },
});

/**
 * Auth rate limiter — against password guessing on sign-in and invite links.
 * 10 failed attempts per 15 minutes per IP; successful sign-ins are not counted.
 */
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many authentication attempts",
    message: "Too many login attempts. Please retry after 15 minutes.",
    retryAfter: 900,
  },
});

/**
 * AI agent run limiter — prevent abuse of expensive AI operations.
 * 20 agent runs per minute per IP.
 */
export const agentRunRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many agent run requests",
    message: "Agent run rate limit exceeded. Please retry after 60 seconds.",
    retryAfter: 60,
  },
});

/**
 * New workspaces — 20 registrations (successful or not) per hour per IP.
 */
export const registerRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many sign-up attempts",
    message: "Too many sign-up attempts from this network. Please retry in an hour.",
    retryAfter: 3600,
  },
});
