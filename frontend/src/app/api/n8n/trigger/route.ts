import { NextRequest, NextResponse } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/**
 * Triggers a whitelisted n8n workflow through Express (which signs and reports the dispatch
 * honestly). Body: `{ workflow: string, payload?: object }`.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const workflow = typeof body?.workflow === "string" ? body.workflow : "";
  if (!/^[a-z0-9-]{1,64}$/.test(workflow)) {
    return NextResponse.json({ error: "Unknown workflow" }, { status: 400 });
  }
  return proxyToExpress(req, {
    path: `/n8n/trigger/${workflow}`,
    rawBody: JSON.stringify(body?.payload ?? {}),
    headers: { "content-type": "application/json" },
  });
}
