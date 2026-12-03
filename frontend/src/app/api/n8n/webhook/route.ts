import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/**
 * Inbound n8n audit results. Forwards the exact raw bytes and auth headers to Express, which
 * owns signature verification and tenant scoping (SECURITY_ASSESSMENT S3).
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  return proxyToExpress(req, { path: "/n8n/webhook/lead-audit", rawBody });
}
