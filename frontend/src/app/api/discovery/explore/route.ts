import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Interactive business discovery (OpenStreetMap free or Google Places), via Express. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/explore", timeoutMs: 60_000 });
}
