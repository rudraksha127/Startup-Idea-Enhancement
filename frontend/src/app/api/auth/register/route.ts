import { NextRequest, NextResponse } from "next/server";
import { registerSchema } from "@/lib/validations/auth";
import { forwardCredentials } from "@/lib/api/auth-session";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const result = registerSchema.safeParse(body);
  if (!result.success) {
    return NextResponse.json({ error: "Validation failed", details: result.error.format() }, { status: 400 });
  }
  const { name, email, password, organizationName } = result.data;
  return forwardCredentials(
    "/auth/register",
    {
      name,
      email: email.toLowerCase(),
      password,
      organizationName: organizationName || `${name}'s Agency`,
    },
    201,
    req.headers.get("x-forwarded-for")
  );
}
