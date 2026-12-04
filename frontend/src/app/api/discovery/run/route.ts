import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** "Run now": today's due searches. Each found website is audited, so this can take minutes. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/run", timeoutMs: 300_000 });
}
