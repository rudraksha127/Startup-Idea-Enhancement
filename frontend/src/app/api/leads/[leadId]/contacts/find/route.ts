import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

/** Reads the business's own website for published contacts (two pages at most). */
export async function POST(req: NextRequest, context: RouteContext) {
  const { leadId } = await context.params;
  return proxyToExpress(req, { path: `/leads/${encodeURIComponent(leadId)}/contacts/find`, timeoutMs: 45_000 });
}
