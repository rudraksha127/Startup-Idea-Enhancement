import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

/** Contacts stored for the lead, with where each came from. */
export async function GET(req: NextRequest, context: RouteContext) {
  const { leadId } = await context.params;
  return proxyToExpress(req, { path: `/leads/${encodeURIComponent(leadId)}/contacts` });
}
