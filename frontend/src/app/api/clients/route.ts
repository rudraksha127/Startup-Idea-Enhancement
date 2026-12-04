import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** List (query: status, search) and create clients. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/clients" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/clients" });
}
