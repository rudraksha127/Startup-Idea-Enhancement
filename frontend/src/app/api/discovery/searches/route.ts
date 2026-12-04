import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Daily discovery saved searches, via Express. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/searches" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/discovery/searches" });
}
