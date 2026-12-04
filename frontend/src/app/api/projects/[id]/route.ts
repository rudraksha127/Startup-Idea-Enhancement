import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/projects/${encodeURIComponent(id)}` });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/projects/${encodeURIComponent(id)}` });
}
