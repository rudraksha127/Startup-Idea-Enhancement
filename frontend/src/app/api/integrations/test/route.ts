import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Admin: run the live check for one provider. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/integrations/test", timeoutMs: 20_000 });
}
