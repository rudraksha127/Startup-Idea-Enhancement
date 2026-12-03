import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

/** Runs the real website audit in Express (SSRF-guarded fetch). Allow for slow sites. */
export async function POST(req: NextRequest, context: RouteContext) {
  const { leadId } = await context.params;
  return proxyToExpress(req, { path: `/leads/${encodeURIComponent(leadId)}/audit`, timeoutMs: 45_000 });
}
