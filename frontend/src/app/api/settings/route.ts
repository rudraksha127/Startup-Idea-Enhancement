import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Organization settings, compliance facts and integration status. PATCH (admin): rename. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/settings" });
}

export async function PATCH(req: NextRequest) {
  return proxyToExpress(req, { path: "/settings" });
}
