import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Approves a run that is waiting for approval (owner/admin; Express enforces it). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return proxyToExpress(req, { path: `/agents/runs/${encodeURIComponent(runId)}/approve`, timeoutMs: 30_000 });
}
