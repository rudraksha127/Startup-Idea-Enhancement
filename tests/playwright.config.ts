import os from "os";
import path from "path";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests that click through the real app (Next + Express + database).
 *
 * - BASE_URL set (e.g. http://localhost:3000): reuse servers that are already running.
 * - Otherwise Playwright starts its own Express API (port 4100, a fresh PGlite database in the
 *   temp folder, daily discovery timer off) and the Next app (port 3100) pointed at it.
 * Every test registers its own workspace, so tests never share data.
 */
const webPort = process.env.E2E_PORT || "3100";
const apiPort = process.env.E2E_API_PORT || "4100";
const baseURL = process.env.BASE_URL || `http://localhost:${webPort}`;
const rootDir = path.resolve(__dirname, "..");
const dbDir = path.join(os.tmpdir(), `agencyos-e2e-${Date.now()}`).replace(/\\/g, "/");

export default defineConfig({
  testDir: "./e2e",
  // Only the current suites; tests/e2e/agencyos.spec.ts targets the removed demo data and is not run.
  testMatch: /.*\.e2e\.ts$/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.BASE_URL
    ? undefined
    : [
        {
          command: "npx tsx backend/src/server.ts",
          cwd: rootDir,
          url: `http://localhost:${apiPort}/health`,
          timeout: 120_000,
          reuseExistingServer: false,
          env: {
            NODE_ENV: "development",
            PORT: apiPort,
            DATABASE_URL: `pglite:${dbDir}`,
            DISCOVERY_ENABLED: "false",
            JWT_SECRET: process.env.JWT_SECRET || "e2e-only-jwt-secret-not-for-production-0123456789",
            ALLOWED_ORIGINS: `http://localhost:${webPort}`,
          },
        },
        {
          command: `npx next dev frontend -p ${webPort}`,
          cwd: rootDir,
          url: baseURL,
          timeout: 180_000,
          reuseExistingServer: false,
          env: { NEXT_PUBLIC_API_URL: `http://localhost:${apiPort}/api/v1` },
        },
      ],
});
