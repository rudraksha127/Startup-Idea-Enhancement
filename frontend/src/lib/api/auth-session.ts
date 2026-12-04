import { NextResponse } from "next/server";
import { COOKIE_NAME } from "@/lib/auth/jwt";
import { getExpressApiBaseUrl } from "@/lib/api/express-proxy";

const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/**
 * Sends credentials to an Express auth endpoint and, only on success, stores the token Express
 * signed in the httpOnly session cookie. Next never mints its own tokens and never falls back
 * to another user store (SECURITY_ASSESSMENT S2).
 */
export async function forwardCredentials(
  path: "/auth/login" | "/auth/register",
  body: Record<string, unknown>,
  successStatus: number,
  /** The browser's X-Forwarded-For, so the API's sign-in limit applies per visitor, not per proxy. */
  forwardedFor?: string | null
): Promise<NextResponse> {
  let base: string;
  try {
    base = getExpressApiBaseUrl();
  } catch {
    return NextResponse.json({ error: "Authentication service is not configured" }, { status: 503 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: "Authentication service is unreachable" }, { status: 502 });
  }

  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok) {
    return NextResponse.json(
      { error: data?.error || "Authentication failed", message: data?.message },
      { status: upstream.status }
    );
  }
  if (typeof data?.token !== "string" || data.token.length === 0) {
    return NextResponse.json({ error: "Authentication service returned no session" }, { status: 502 });
  }

  const response = NextResponse.json(
    { success: true, user: data.user, organization: data.user?.organization ?? data.organization },
    { status: successStatus }
  );
  response.cookies.set(COOKIE_NAME, data.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  });
  return response;
}
