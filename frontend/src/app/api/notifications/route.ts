import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Items needing attention, computed by the Express API from the workspace's own records. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/notifications" });
}
