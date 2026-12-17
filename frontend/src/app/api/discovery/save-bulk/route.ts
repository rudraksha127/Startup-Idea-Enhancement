import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Bulk save discovered prospects into CRM with dedupe, via Express. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/save-bulk", timeoutMs: 30_000 });
}
