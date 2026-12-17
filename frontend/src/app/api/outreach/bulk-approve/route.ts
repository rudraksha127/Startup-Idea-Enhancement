import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Founder-gated batch approval for Pending_Approval outreach messages via Express. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/outreach/bulk-approve" });
}
