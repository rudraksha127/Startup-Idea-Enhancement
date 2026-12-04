import { NextRequest, NextResponse } from "next/server";

/**
 * The single path from Next route handlers to the Express API (ADR-007: Express is the only API).
 *
 * - Requires NEXT_PUBLIC_API_URL (e.g. http://localhost:4000/api/v1). No hardcoded fallback host.
 * - Preserves the upstream status code and body. No silent fallback to another data store.
 * - Times out instead of hanging.
 */
export const DEFAULT_PROXY_TIMEOUT_MS = 15_000;

export class ExpressApiNotConfiguredError extends Error {
  constructor() {
    super("NEXT_PUBLIC_API_URL is not configured");
    this.name = "ExpressApiNotConfiguredError";
  }
}

export function getExpressApiBaseUrl(): string {
  const base = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!base) throw new ExpressApiNotConfiguredError();
  return base.replace(/\/+$/, "");
}

export interface ProxyOptions {
  /** Path on the Express API, relative to the base URL, e.g. "/leads". */
  path: string;
  /** Raw body to forward unchanged (used for signed webhooks). */
  rawBody?: string;
  /** Extra request headers to forward. Auth headers are forwarded automatically. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

// x-forwarded-for carries the browser's address so the API rate-limits per visitor, not per proxy.
const FORWARDED_HEADERS = ["authorization", "content-type", "stripe-signature", "x-n8n-signature", "x-n8n-secret", "x-forwarded-for"];

export async function proxyToExpress(req: NextRequest, options: ProxyOptions): Promise<NextResponse> {
  let base: string;
  try {
    base = getExpressApiBaseUrl();
  } catch {
    return NextResponse.json({ error: "API is not configured" }, { status: 503 });
  }

  const headers: Record<string, string> = {};
  for (const name of FORWARDED_HEADERS) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  if (!headers.authorization) {
    const cookie = req.cookies.get("agencyos_token")?.value;
    if (cookie) headers.authorization = `Bearer ${cookie}`;
  }
  Object.assign(headers, options.headers);

  const method = req.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD";
  const body = hasBody ? (options.rawBody ?? (await req.text())) : undefined;
  const search = req.nextUrl.search;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS);
  try {
    const upstream = await fetch(`${base}${options.path}${search}`, {
      method,
      headers,
      body,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") || "application/json" },
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    return NextResponse.json(
      { error: timedOut ? "API request timed out" : "API is unreachable" },
      { status: timedOut ? 504 : 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
