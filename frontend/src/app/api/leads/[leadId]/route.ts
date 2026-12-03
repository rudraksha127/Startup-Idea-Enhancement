import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

const pathFor = async (context: RouteContext) => `/leads/${encodeURIComponent((await context.params).leadId)}`;

export async function GET(req: NextRequest, context: RouteContext) {
  return proxyToExpress(req, { path: await pathFor(context) });
}

/** Field edits and stage moves (`{ stage, lostReason? }`); Express enforces the transition table. */
export async function PATCH(req: NextRequest, context: RouteContext) {
  return proxyToExpress(req, { path: await pathFor(context) });
}

export async function DELETE(req: NextRequest, context: RouteContext) {
  return proxyToExpress(req, { path: await pathFor(context) });
}
