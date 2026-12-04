import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** The organization's own service packages. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/templates" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/templates" });
}
