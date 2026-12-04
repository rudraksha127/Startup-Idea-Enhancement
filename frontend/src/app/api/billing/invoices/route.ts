import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** List (query: status) and create invoices. An invoice needs an existing client. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/billing/invoices" });
}

export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/billing/invoices" });
}
