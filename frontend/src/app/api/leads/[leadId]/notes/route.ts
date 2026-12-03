import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

interface RouteContext {
  params: Promise<{ leadId: string }>;
}

const pathFor = async (context: RouteContext) => `/leads/${encodeURIComponent((await context.params).leadId)}/notes`;

export async function GET(req: NextRequest, context: RouteContext) {
  return proxyToExpress(req, { path: await pathFor(context) });
}

export async function POST(req: NextRequest, context: RouteContext) {
  return proxyToExpress(req, { path: await pathFor(context) });
}
