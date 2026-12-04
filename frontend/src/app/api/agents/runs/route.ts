import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Stored agent runs for the organization, newest first. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/agents/runs" });
}
