import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Current user and organisation, as Express knows them. No token-only or demo fallback. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/auth/me" });
}
