import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Billed / paid / pending / overdue totals from stored invoices. */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/billing/metrics" });
}
