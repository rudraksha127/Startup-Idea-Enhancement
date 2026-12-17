import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Category-wise business directory stats and leads, via Express. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/directory" });
}
