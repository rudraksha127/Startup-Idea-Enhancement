import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Autonomous SMB multi-city discovery, enrichment, and outreach queue runner via Express. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/autonomous-campaign", timeoutMs: 90_000 });
}
