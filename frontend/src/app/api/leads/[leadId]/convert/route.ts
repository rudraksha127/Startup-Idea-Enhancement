import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

/** Idempotent lead → client conversion (`{ dealValue?, projectTitle? }`). */
export async function POST(req: NextRequest, context: RouteContext) {
  const { leadId } = await context.params;
  return proxyToExpress(req, { path: `/leads/${encodeURIComponent(leadId)}/convert` });
}
