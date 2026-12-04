import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../../backend/src/app.js";
import { generalRateLimitKey } from "../../backend/src/middleware/rate-limit.js";

/**
 * The Next app proxies every browser request from one address. The API must rate-limit each
 * visitor (the X-Forwarded-For the trusted proxy passes on), not the proxy as a whole.
 */
describe("rate limits are per visitor behind the Next proxy", () => {
  const attempt = (ip: string) =>
    request(app).post("/api/v1/auth/login").set("x-forwarded-for", ip).send({ email: "nobody@example.test", password: "x" });

  it("one visitor hitting the sign-in limit does not lock out another", async () => {
    let blocked = false;
    for (let i = 0; i < 12; i++) {
      const res = await attempt("198.51.100.7");
      if (res.status === 429) blocked = true;
    }
    expect(blocked).toBe(true);

    const other = await attempt("198.51.100.8");
    expect(other.status).not.toBe(429);
  });

  it("a client cannot dodge the limit by prepending a fake address", async () => {
    // The request arrives from loopback (the trusted proxy), which appends the real client last.
    for (let i = 0; i < 12; i++) await attempt(`10.9.9.${i}, 198.51.100.20`);
    const res = await attempt("10.9.9.99, 198.51.100.20");
    expect(res.status).toBe(429);
  });

  it("signed-in users each have their own general budget, even from one address", () => {
    expect(generalRateLimitKey({ ip: "198.51.100.30", user: { userId: "u1" } })).toBe("user:u1");
    expect(generalRateLimitKey({ ip: "198.51.100.30", user: { userId: "u2" } })).toBe("user:u2");
    expect(generalRateLimitKey({ ip: "198.51.100.30" })).toBe("ip:198.51.100.30");
  });

  it("successful sign-ins do not use up the failed-attempt budget", async () => {
    const ip = "198.51.100.40";
    const email = `rl-ok-${Date.now()}@example.test`;
    const password = `Pw-${Math.random().toString(36).slice(2)}-ok`;
    const reg = await request(app).post("/api/v1/auth/register").set("x-forwarded-for", ip).send({ name: "RL", email, password, organizationName: "RL Org" });
    expect(reg.status).toBe(201);
    for (let i = 0; i < 12; i++) {
      const res = await request(app).post("/api/v1/auth/login").set("x-forwarded-for", ip).send({ email, password });
      expect(res.status).toBe(200);
    }
  });
});
