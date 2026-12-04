import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Header search over the organization's leads, clients and projects (query: q). */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/search" });
}
