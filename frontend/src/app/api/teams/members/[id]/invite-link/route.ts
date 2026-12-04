import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";
type Params = { params: Promise<{ id: string }> };

/** Admin: issue a fresh invite link for a member who has not joined yet. */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  return proxyToExpress(req, { path: `/teams/members/${encodeURIComponent(id)}/invite-link` });
}
