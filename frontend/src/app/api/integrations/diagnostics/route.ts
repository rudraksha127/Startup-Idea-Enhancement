import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/integrations/diagnostics" });
}
