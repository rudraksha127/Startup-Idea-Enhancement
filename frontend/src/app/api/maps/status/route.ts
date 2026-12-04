import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Whether a Google Places server key is configured. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/maps/status" });
}
