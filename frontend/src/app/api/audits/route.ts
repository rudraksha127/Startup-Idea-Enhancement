import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Stored website audits across the organization's leads, newest first. Audits run per lead (POST /api/leads/:id/audit). */
export async function GET(req: NextRequest) {
  return proxyToExpress(req, { path: "/leads/audits" });
}
