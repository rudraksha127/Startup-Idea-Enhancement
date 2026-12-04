import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** How many saved searches run each day. */
export async function PUT(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/settings" });
}
