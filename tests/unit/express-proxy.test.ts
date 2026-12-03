// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxyToExpress } from "@/lib/api/express-proxy";

const ORIGINAL = process.env.NEXT_PUBLIC_API_URL;

afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_API_URL;
  else process.env.NEXT_PUBLIC_API_URL = ORIGINAL;
});

describe("proxyToExpress", () => {
  it("returns 503 instead of falling back when the API URL is not configured", async () => {
    delete process.env.NEXT_PUBLIC_API_URL;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const res = await proxyToExpress(new NextRequest("http://app.test/api/leads"), { path: "/leads" });
    expect(res.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("forwards raw body, signature header and query, and preserves the upstream status", async () => {
    process.env.NEXT_PUBLIC_API_URL = "http://api.test/api/v1/";
    const fetchSpy = vi.fn().mockResolvedValue(new Response('{"error":"Invalid webhook signature"}', { status: 400 }));
    vi.stubGlobal("fetch", fetchSpy);

    const raw = '{"id":"evt_1","type":"invoice.paid"}';
    const req = new NextRequest("http://app.test/api/billing/webhook?x=1", {
      method: "POST",
      body: raw,
      headers: { "stripe-signature": "t=1,v1=abc", "content-type": "application/json" },
    });
    const res = await proxyToExpress(req, { path: "/billing/webhook", rawBody: raw });

    expect(res.status).toBe(400);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("http://api.test/api/v1/billing/webhook?x=1");
    expect(init.body).toBe(raw);
    expect(init.headers["stripe-signature"]).toBe("t=1,v1=abc");
  });

  it("turns the session cookie into a bearer token", async () => {
    process.env.NEXT_PUBLIC_API_URL = "http://api.test/api/v1";
    const fetchSpy = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const req = new NextRequest("http://app.test/api/leads", { headers: { cookie: "agencyos_token=tok123" } });
    await proxyToExpress(req, { path: "/leads" });
    expect(fetchSpy.mock.calls[0][1].headers.authorization).toBe("Bearer tok123");
  });

  it("returns 502 when the API is unreachable (no silent fallback)", async () => {
    process.env.NEXT_PUBLIC_API_URL = "http://api.test/api/v1";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const res = await proxyToExpress(new NextRequest("http://app.test/api/leads"), { path: "/leads" });
    expect(res.status).toBe(502);
  });
});
