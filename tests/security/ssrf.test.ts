// @vitest-environment node
/**
 * S8: the website audit engine must not reach non-public addresses, whether named directly,
 * through DNS, through IPv4-mapped/embedded IPv6 forms, or through a redirect; and must cap the
 * body while streaming.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BlockedAddressError,
  isNonPublicAddress,
  safeGet,
} from "../../backend/src/modules/leads/safe-fetch.js";
import {
  UnsafeAuditUrlError,
  runBackendWebsiteAudit,
  validateAuditUrl,
} from "../../backend/src/modules/leads/website-audit-engine.js";

const resolveTo = (...addresses: string[]) => async () =>
  addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

describe("address policy", () => {
  it.each([
    "0.0.0.0",
    "10.1.2.3",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.5.5",
    "192.168.1.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:169.254.169.254",
    "::ffff:a9fe:a9fe",
    "::127.0.0.1",
    "64:ff9b::a9fe:a9fe",
    "2002:7f00:1::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "not-an-ip",
  ])("blocks %s", (ip) => {
    expect(isNonPublicAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "::ffff:8.8.8.8", "2002:0808:0808::"])(
    "allows public %s",
    (ip) => {
      expect(isNonPublicAddress(ip)).toBe(false);
    }
  );

  it.each([
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://[::ffff:169.254.169.254]/latest/meta-data",
    "http://[64:ff9b::a9fe:a9fe]/",
    "http://[fd00::1]/",
    "http://0177.0.0.1/",
    "http://2130706433/",
    "http://127.1/",
  ])("URL validator rejects %s", (url) => {
    expect(() => validateAuditUrl(url)).toThrow(UnsafeAuditUrlError);
  });
});

describe("guarded fetch", () => {
  let server: http.Server;
  let port = 0;
  const hostHeaders: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hostHeaders.push(String(req.headers.host));
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "text/html" });
        const chunk = "x".repeat(16 * 1024);
        let sent = 0;
        const pump = () => {
          while (sent < 2 * 1024 * 1024) {
            sent += chunk.length;
            if (!res.write(chunk)) return res.once("drain", pump);
          }
          res.end();
        };
        res.on("error", () => undefined);
        pump();
        return;
      }
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><title>ok</title></html>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("refuses a public-looking name that resolves to a private address", async () => {
    await expect(
      safeGet(new URL(`http://shop.example.com:${port}/`), { lookupAll: resolveTo("127.0.0.1") })
    ).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it("refuses when ANY of the DNS answers is private (mixed answer rebinding)", async () => {
    await expect(
      safeGet(new URL(`http://shop.example.com:${port}/`), { lookupAll: resolveTo("93.184.216.34", "10.0.0.5") })
    ).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it("refuses an IPv4-mapped IPv6 DNS answer", async () => {
    await expect(
      safeGet(new URL(`http://shop.example.com:${port}/`), { lookupAll: resolveTo("::ffff:127.0.0.1") })
    ).rejects.toBeInstanceOf(BlockedAddressError);
  });

  it("connects to the address the check approved (pinned), keeping the original Host", async () => {
    // Loopback is allowed only through the test policy seam, so the local server is reachable.
    const res = await safeGet(new URL(`http://pinned.example.com:${port}/`), {
      lookupAll: resolveTo("127.0.0.1"),
      isBlocked: () => false,
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain("<title>ok</title>");
    expect(hostHeaders.at(-1)).toBe(`pinned.example.com:${port}`);
  });

  it("caps the body while streaming instead of buffering everything", async () => {
    const res = await safeGet(new URL(`http://big.example.com:${port}/big`), {
      lookupAll: resolveTo("127.0.0.1"),
      isBlocked: () => false,
      maxBytes: 4096,
    });
    expect(res.truncated).toBe(true);
    expect(res.body.length).toBe(4096);
  });
});

describe("audit engine SSRF behaviour", () => {
  it("turns a DNS answer pointing at cloud metadata into an unsafe-URL error, not an 'unreachable' audit", async () => {
    await expect(
      runBackendWebsiteAudit(
        { website: "https://looks-public.example.com" },
        { fetchPage: (url) => safeGet(url, { lookupAll: resolveTo("169.254.169.254") }) }
      )
    ).rejects.toBeInstanceOf(UnsafeAuditUrlError);
  });

  it("re-validates redirects and refuses a hop to a mapped-IPv6 loopback", async () => {
    await expect(
      runBackendWebsiteAudit(
        { website: "https://redirector.example.com" },
        { fetchPage: async () => ({ status: 302, location: "http://[::ffff:127.0.0.1]:8080/admin", body: "", truncated: false }) }
      )
    ).rejects.toBeInstanceOf(UnsafeAuditUrlError);
  });

  it("stops after too many redirects and reports the site honestly as unreachable", async () => {
    const report = await runBackendWebsiteAudit(
      { website: "https://loop.example.com" },
      { fetchPage: async (url) => ({ status: 302, location: `${url.origin}/next`, body: "", truncated: false }) }
    );
    expect(report.dataMode).toBe("unreachable");
    expect(report.overallScore).toBe(0);
  });
});
