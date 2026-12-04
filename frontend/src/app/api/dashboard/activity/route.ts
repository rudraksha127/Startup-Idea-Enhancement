import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** The organization's recent audit-log entries. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/dashboard/activity" });
}
