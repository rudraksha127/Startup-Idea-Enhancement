import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** The opt-out list. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/outreach/suppressions" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/outreach/suppressions" });
}
