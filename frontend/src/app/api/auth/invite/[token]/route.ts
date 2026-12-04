import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

type Params = { params: Promise<{ token: string }> };

/** Public: who an invite link is for (no secrets). */
export async function GET(req: NextRequest, { params }: Params) {
  const { token } = await params;
  return proxyToExpress(req, { path: `/auth/invite/${encodeURIComponent(token)}` });
}
