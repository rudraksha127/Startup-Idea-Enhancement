import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Daily closing-target funnel pacing metrics via Express. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/daily-target" });
}
