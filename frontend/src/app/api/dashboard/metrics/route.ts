import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Dashboard numbers, computed by Express from stored rows. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/dashboard/metrics" });
}
