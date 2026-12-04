import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** The agent catalogue, with which agents actually run. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/agents" });
}
