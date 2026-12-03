import net from "node:net";
import { BlockedAddressError, isNonPublicAddress, safeGet, type SafeFetchResult } from "./safe-fetch.js";

export class UnsafeAuditUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeAuditUrlError";
  }
}

export interface BackendAuditOutput {
  performanceScore: number;
  seoScore: number;
  accessibilityScore: number;
  mobileScore: number;
  overallScore: number;
  opportunityScore: number;
  detectedTech: string;
  dataMode: "live_html" | "no_website" | "unreachable";
  issues: Array<{ type: "critical" | "warning" | "passed"; title: string; detail: string }>;
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // IP literals (v4, v6, IPv4-mapped v6, NAT64, 6to4…) use the same policy as resolved DNS answers.
  if (net.isIP(host)) return isNonPublicAddress(host);
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal" ||
    !host.includes(".") ||
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+$/i.test(host)
  ) {
    return true;
  }
  return false;
}

export function validateAuditUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new UnsafeAuditUrlError(`Malformed URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new UnsafeAuditUrlError(`Unsupported protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password || isPrivateHost(parsed.hostname)) {
    throw new UnsafeAuditUrlError(`Blocked unsafe or internal target host: ${parsed.hostname}`);
  }
  return parsed;
}

export interface AuditFetchDeps {
  /** Single-hop GET. Defaults to the SSRF-guarded `safeGet` (DNS-checked, pinned, body-capped). */
  fetchPage?: (url: URL) => Promise<SafeFetchResult>;
}

export async function runBackendWebsiteAudit(
  params: {
    website?: string;
    rating?: number;
    reviewCount?: number;
  },
  deps: AuditFetchDeps = {}
): Promise<BackendAuditOutput> {
  const fetchPage = deps.fetchPage ?? ((url: URL) => safeGet(url, { timeoutMs: 7000, maxBytes: 512 * 1024 }));
  const rawUrl = (params.website || "").trim();
  if (!rawUrl) {
    return {
      performanceScore: 0,
      seoScore: 0,
      accessibilityScore: 0,
      mobileScore: 0,
      overallScore: 0,
      opportunityScore: 95,
      detectedTech: "None (No Website Configured)",
      dataMode: "no_website",
      issues: [
        {
          type: "critical",
          title: "No Website URL Configured",
          detail: "Prospect has no website configured; greenfield website creation recommended.",
        },
      ],
    };
  }

  let targetUrl = validateAuditUrl(rawUrl);
  const start = Date.now();
  try {
    let res: SafeFetchResult | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      try {
        res = await fetchPage(targetUrl);
      } catch (err) {
        if (err instanceof BlockedAddressError) throw new UnsafeAuditUrlError(err.message);
        throw err;
      }
      if (res.status >= 300 && res.status < 400) {
        if (!res.location) break;
        targetUrl = validateAuditUrl(new URL(res.location, targetUrl).toString());
        if (hop === 3) throw new Error("Too many redirects");
        continue;
      }
      break;
    }

    if (!res || res.status >= 500 || (res.status >= 300 && res.status < 400)) {
      throw new Error(`HTTP ${res?.status ?? "unreachable"}`);
    }

    const ttfbMs = Date.now() - start;
    const html = res.body;
    const lower = html.toLowerCase();

    const hasHttps = targetUrl.protocol === "https:";
    // Attribute values may be unquoted in valid HTML (e.g. example.com: <meta name=viewport ...>).
    const hasViewport = /<meta[^>]+name\s*=\s*["']?viewport["'\s>\/]/i.test(html);
    const hasTitle = /<title[^>]*>[\s\S]*?<\/title>/i.test(html);
    const hasDescription = /<meta[^>]+name\s*=\s*["']?description["'\s>\/]/i.test(html);
    const hasH1 = /<h1[\s>]/i.test(html);
    const hasSchema = lower.includes("application/ld+json");

    const tech: string[] = [];
    if (lower.includes("/_next/static")) tech.push("Next.js");
    if (lower.includes("wp-content")) tech.push("WordPress");
    if (lower.includes("cdn.shopify.com")) tech.push("Shopify");
    if (lower.includes("jquery")) tech.push("jQuery");
    if (tech.length === 0) tech.push("Custom HTML");

    const performanceScore = Math.max(15, Math.min(100, 100 - Math.round(ttfbMs / 40)));
    const seoScore = (hasTitle ? 30 : 0) + (hasDescription ? 25 : 0) + (hasH1 ? 25 : 0) + (hasSchema ? 20 : 0);
    const mobileScore = hasViewport ? Math.round(performanceScore * 0.5 + 50) : Math.max(20, Math.round(performanceScore * 0.45));
    const accessibilityScore = (hasTitle ? 35 : 10) + (hasH1 ? 35 : 10) + (hasViewport ? 30 : 0);
    const securityScore = hasHttps ? 80 : 15;
    const overallScore = Math.round(performanceScore * 0.3 + seoScore * 0.25 + mobileScore * 0.2 + securityScore * 0.15 + accessibilityScore * 0.1);
    const opportunityScore = Math.max(20, Math.min(98, 100 - overallScore + ((params.reviewCount || 0) >= 100 ? 12 : 5)));

    const issues: BackendAuditOutput["issues"] = [
      hasHttps
        ? { type: "passed", title: "HTTPS / TLS Active", detail: "Secure TLS transport verified." }
        : { type: "critical", title: "Missing HTTPS Encryption", detail: "Site serves over insecure HTTP." },
    ];
    if (!hasViewport) {
      issues.push({ type: "critical", title: "Missing Mobile Viewport Meta Tag", detail: "Mobile layout scaling tag not detected." });
    }
    if (!hasSchema) {
      issues.push({ type: "warning", title: "Missing LocalBusiness JSON-LD Schema", detail: "Structured schema markup missing from page source." });
    }

    return {
      performanceScore,
      seoScore,
      accessibilityScore,
      mobileScore,
      overallScore,
      opportunityScore,
      detectedTech: tech.join(", "),
      dataMode: "live_html",
      issues,
    };
  } catch (err: unknown) {
    if (err instanceof UnsafeAuditUrlError) throw err;
    const reason = err instanceof Error ? err.message : "Origin unreachable";
    return {
      performanceScore: 0,
      seoScore: 0,
      accessibilityScore: 0,
      mobileScore: 0,
      overallScore: 0,
      opportunityScore: 90,
      detectedTech: "Unreachable",
      dataMode: "unreachable",
      issues: [
        {
          type: "critical",
          title: "Website Unreachable",
          detail: `Live fetch failed (${reason}).`,
        },
      ],
    };
  }
}
