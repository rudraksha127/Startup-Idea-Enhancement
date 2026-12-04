import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** List (query: clientId) and create projects. A project needs an existing client. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/projects" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/projects" });
}
