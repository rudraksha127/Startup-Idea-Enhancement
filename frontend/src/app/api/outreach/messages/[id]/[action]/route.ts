import { NextRequest, NextResponse } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

type Params = { params: Promise<{ id: string; action: string }> };
const ACTIONS = new Set(["submit", "approve", "reject", "draft", "mark-sent", "reply"]);

/** Workflow steps for one message. Only known steps are forwarded. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id, action } = await params;
  if (!ACTIONS.has(action)) return NextResponse.json({ error: "Unknown action" }, { status: 404 });
  return proxyToExpress(req, { path: `/outreach/messages/${encodeURIComponent(id)}/${action}` });
}
