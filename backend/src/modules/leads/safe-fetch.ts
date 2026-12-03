/**
 * SSRF-safe single-hop HTTP GET for the website audit engine (SECURITY_ASSESSMENT S8).
 *
 * - Every DNS answer is checked; if ANY resolved address is non-public the request is refused.
 * - The check runs inside the socket's `lookup` hook, so the address that was checked is the
 *   address that is connected to (no DNS-rebinding window between check and connect).
 * - IP literals never reach `lookup`, so the URL validator checks them with the same policy.
 * - The body is capped while streaming; the socket is destroyed once the cap is reached.
 * - Redirects are NOT followed here; the caller re-validates every Location.
 */
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import type { LookupFunction } from "node:net";

export class BlockedAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedAddressError";
  }
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
}

function inV4(ip: number, base: string, bits: number): boolean {
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip & mask) === (ipv4ToInt(base) & mask);
}

const BLOCKED_V4: Array<[string, number]> = [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local / cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
];

function isBlockedV4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  return BLOCKED_V4.some(([base, bits]) => inV4(n, base, bits));
}

/** Expands an IPv6 address (optionally with a trailing dotted IPv4) to 8 16-bit groups. */
function expandV6(ip: string): number[] | null {
  let addr = ip.toLowerCase().split("%")[0];
  const dotted = addr.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    if (net.isIPv4(dotted[2]) === false) return null;
    const n = ipv4ToInt(dotted[2]);
    addr = `${dotted[1]}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => Number.isInteger(g) && g >= 0 && g <= 0xffff) ? groups : null;
}

function v4FromGroups(hi: number, lo: number): string {
  return [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join(".");
}

function isBlockedV6(ip: string): boolean {
  const g = expandV6(ip);
  if (!g) return true; // unparseable: fail closed
  const allZeroUpTo = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (allZeroUpTo(8)) return true; // ::
  if (allZeroUpTo(7) && g[7] === 1) return true; // ::1
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d → judge the embedded IPv4.
  if (allZeroUpTo(5) && g[5] === 0xffff) return isBlockedV4(v4FromGroups(g[6], g[7]));
  if (allZeroUpTo(6)) return isBlockedV4(v4FromGroups(g[6], g[7]));
  // NAT64 64:ff9b::/96 embeds an IPv4 address.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isBlockedV4(v4FromGroups(g[6], g[7]));
  }
  // 6to4 2002::/16 embeds an IPv4 address in groups 1-2.
  if (g[0] === 0x2002) return isBlockedV4(v4FromGroups(g[1], g[2]));
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && g.slice(1, 4).every((x) => x === 0)) return true; // discard-only 100::/64
  return false;
}

/** True when `ip` is not a publicly routable unicast address. Non-IP input is treated as blocked. */
export function isNonPublicAddress(ip: string): boolean {
  const kind = net.isIP(ip.replace(/^\[|\]$/g, ""));
  const bare = ip.replace(/^\[|\]$/g, "");
  if (kind === 4) return isBlockedV4(bare);
  if (kind === 6) return isBlockedV6(bare);
  return true;
}

type LookupAll = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

const systemLookupAll: LookupAll = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  userAgent?: string;
  /** Test seam: replaces the system resolver. */
  lookupAll?: LookupAll;
  /** Test seam: replaces the address policy. Production always uses isNonPublicAddress. */
  isBlocked?: (ip: string) => boolean;
}

export interface SafeFetchResult {
  status: number;
  location: string | null;
  body: string;
  truncated: boolean;
}

/** A `lookup` hook that resolves, rejects if any answer is non-public, and returns only checked addresses. */
export function makeGuardedLookup(lookupAll: LookupAll, isBlocked: (ip: string) => boolean): LookupFunction {
  return ((hostname: string, options: { all?: boolean } | number, callback: (...args: unknown[]) => void) => {
    const wantAll = typeof options === "object" && options !== null && options.all === true;
    lookupAll(hostname)
      .then((answers) => {
        if (answers.length === 0) {
          callback(new BlockedAddressError(`No addresses for ${hostname}`));
          return;
        }
        const bad = answers.find((a) => isBlocked(a.address));
        if (bad) {
          callback(new BlockedAddressError(`Blocked non-public address ${bad.address} for ${hostname}`));
          return;
        }
        if (wantAll) callback(null, answers);
        else callback(null, answers[0].address, answers[0].family);
      })
      .catch((err) => callback(err));
  }) as unknown as LookupFunction;
}

export function safeGet(url: URL, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? 7000;
  const maxBytes = opts.maxBytes ?? 512 * 1024;
  const isBlocked = opts.isBlocked ?? isNonPublicAddress;
  const lookup = makeGuardedLookup(opts.lookupAll ?? systemLookupAll, isBlocked);

  // IP literals bypass `lookup`, so judge them directly.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && isBlocked(host)) {
    return Promise.reject(new BlockedAddressError(`Blocked non-public address ${host}`));
  }

  const mod = url.protocol === "https:" ? https : url.protocol === "http:" ? http : null;
  if (!mod) return Promise.reject(new BlockedAddressError(`Unsupported protocol ${url.protocol}`));

  return new Promise<SafeFetchResult>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const req = mod.request(
      url,
      {
        method: "GET",
        lookup,
        agent: false, // no connection reuse across hosts or checks
        headers: { "User-Agent": opts.userAgent ?? "AgencyOS-AuditBot/1.0", Accept: "text/html,*/*;q=0.5" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const locationHeader = res.headers.location;
        const location = Array.isArray(locationHeader) ? locationHeader[0] ?? null : locationHeader ?? null;
        if (status >= 300 && status < 400) {
          res.destroy();
          finish(() => resolve({ status, location, body: "", truncated: false }));
          return;
        }
        const chunks: Buffer[] = [];
        let received = 0;
        let truncated = false;
        res.on("data", (chunk: Buffer) => {
          if (truncated) return;
          const room = maxBytes - received;
          if (chunk.length >= room) {
            chunks.push(chunk.subarray(0, room));
            received = maxBytes;
            truncated = true;
            res.destroy();
            finish(() => resolve({ status, location, body: Buffer.concat(chunks).toString("utf8"), truncated }));
            return;
          }
          chunks.push(chunk);
          received += chunk.length;
        });
        res.on("end", () => finish(() => resolve({ status, location, body: Buffer.concat(chunks).toString("utf8"), truncated })));
        res.on("error", (err) => finish(() => reject(err)));
      }
    );

    const timer = setTimeout(() => {
      req.destroy(new Error(`Timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    req.on("error", (err) => finish(() => reject(err)));
    req.end();
  });
}
