import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Runs an agent. Placeholder agents are refused by Express (501 AGENT_NOT_IMPLEMENTED). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/agents/${encodeURIComponent(id)}/run`, timeoutMs: 30_000 });
}
