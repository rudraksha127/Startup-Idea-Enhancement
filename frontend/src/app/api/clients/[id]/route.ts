import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/clients/${encodeURIComponent(id)}` });
}

/** Clients are archived (status "Archived"), not deleted: their projects and invoices refer to them. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/clients/${encodeURIComponent(id)}` });
}
