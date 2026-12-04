import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Recent daily discovery runs. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/runs" });
}
