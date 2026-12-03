import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/**
 * Stripe webhook. Forwards the exact raw bytes and the signature header to Express, which owns
 * signature verification, idempotency and invoice state (SECURITY_ASSESSMENT S1).
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  return proxyToExpress(req, { path: "/billing/webhook", rawBody });
}
