import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

/** Business search through Google Places API (New), via Express. No sample or fallback results. */
export async function POST(req: NextRequest) {
  return proxyToExpress(req, { path: "/maps/places/search", timeoutMs: 15_000 });
}
