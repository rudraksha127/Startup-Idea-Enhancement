import { NextRequest, NextResponse } from "next/server";
import { loginSchema } from "@/lib/validations/auth";
import { forwardCredentials } from "@/lib/api/auth-session";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const result = loginSchema.safeParse(body);
  if (!result.success) {
    return NextResponse.json({ error: "Invalid credentials format", details: result.error.format() }, { status: 400 });
  }
  return forwardCredentials(
    "/auth/login",
    { email: result.data.email.toLowerCase(), password: result.data.password },
    200,
    req.headers.get("x-forwarded-for")
  );
}
