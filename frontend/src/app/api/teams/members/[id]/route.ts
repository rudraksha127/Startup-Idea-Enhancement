import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";
type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/teams/members/${encodeURIComponent(id)}` });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/teams/members/${encodeURIComponent(id)}` });
}
