import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** List (query: stage, search, category, page, limit) and create leads. Express owns validation and dedupe. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/leads" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/leads" });
}
