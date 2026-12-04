import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Public: set a password and burn the invite token. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/auth/accept-invite" });
}
