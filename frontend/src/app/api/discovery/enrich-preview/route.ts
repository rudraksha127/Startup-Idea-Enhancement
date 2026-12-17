import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Live website audit + contact extractor preview via Express. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/enrich-preview", timeoutMs: 25_000 });
}
