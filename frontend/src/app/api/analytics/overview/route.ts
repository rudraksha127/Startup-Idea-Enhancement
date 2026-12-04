import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Analytics computed from stored rows (query: range = 30d | 90d | 12m | all). */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/analytics/overview" });
}
