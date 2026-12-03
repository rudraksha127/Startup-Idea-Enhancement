// @vitest-environment node
/**
 * S2: Next auth routes must never mint sessions themselves. The only path to a session
 * cookie is a successful Express login/register.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as register } from "@/app/api/auth/register/route";

const ORIGINAL = process.env.NEXT_PUBLIC_API_URL;

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_URL = "http://api.test/api/v1";
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = ORIGINAL;
});

describe("Next login route", () => {
  it("rejects the old hardcoded founder credentials when Express rejects them", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"error":"Invalid credentials"}', { status: 401 })));
    const res = await login(jsonRequest("http://app.test/api/auth/login", { email: "founder@agencyos.com", password: "password123" }));
    expect(res.status).toBe(401);
    expect(res.cookies.get("agencyos_token")).toBeUndefined();
  });

  it("does not create a session when Express is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const res = await login(jsonRequest("http://app.test/api/auth/login", { email: "a@b.co", password: "whatever123" }));
    expect(res.status).toBe(502);
    expect(res.cookies.get("agencyos_token")).toBeUndefined();
  });

  it("stores exactly the token Express issued on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ token: "express-token", user: { id: "u1" } }), { status: 200 }))
    );
    const res = await login(jsonRequest("http://app.test/api/auth/login", { email: "A@B.co", password: "whatever123" }));
    expect(res.status).toBe(200);
    expect(res.cookies.get("agencyos_token")?.value).toBe("express-token");
  });

  it("returns 503 rather than a local session when the API is not configured", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const res = await login(jsonRequest("http://app.test/api/auth/login", { email: "a@b.co", password: "whatever123" }));
    expect(res.status).toBe(503);
  });
});

describe("Next register route", () => {
  it("does not mint a session when Express registration fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const res = await register(
      jsonRequest("http://app.test/api/auth/register", {
        name: "Test User",
        email: "new@b.co",
        password: "Str0ngPassw0rd!",
        organizationName: "Test Studio",
      })
    );
    expect(res.status).toBe(502);
    expect(res.cookies.get("agencyos_token")).toBeUndefined();
  });
});
