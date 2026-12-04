import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Admin: invite a member. Returns a one-time invite token to share as a link. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/teams/invite" });
}
