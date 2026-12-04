import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Health of the API and its database, as Express reports it. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/health", timeoutMs: 10_000 });
}
