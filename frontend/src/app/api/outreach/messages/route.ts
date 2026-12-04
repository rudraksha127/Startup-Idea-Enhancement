import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Outreach messages: list (query: status, leadId) and draft. Nothing is ever sent from AgencyOS. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/outreach/messages" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/outreach/messages" });
}
