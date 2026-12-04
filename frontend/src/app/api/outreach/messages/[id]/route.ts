import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

type Params = { params: Promise<{ id: string }> };
const path = (id: string) => `/outreach/messages/${encodeURIComponent(id)}`;

export async function GET(req: NextRequest, { params }: Params) {
  return proxyToExpress(req, { path: path((await params).id) });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  return proxyToExpress(req, { path: path((await params).id) });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  return proxyToExpress(req, { path: path((await params).id) });
}
