import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** CSV export of the organization's leads (formula-escaped by Express). */
export async function GET(req: NextRequest) {
  const res = await proxyToExpress(req, { path: "/leads/export" });
  if (res.ok) {
    const date = new Date().toISOString().slice(0, 10);
    res.headers.set("content-disposition", `attachment; filename="leads-${date}.csv"`);
    res.headers.set("cache-control", "no-store");
  }
  return res;
}
