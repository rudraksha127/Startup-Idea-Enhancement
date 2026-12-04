import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";
type Params = { params: Promise<{ id: string }> };

/** Create a project for an existing client from this package. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/templates/${encodeURIComponent(id)}/apply` });
}
