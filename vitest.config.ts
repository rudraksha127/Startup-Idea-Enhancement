import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    // Each test file boots its own in-memory PGlite and applies every migration on first use;
    // under full parallel load that cold start alone can exceed vitest's 5 s default.
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Local .env keys are blanked so tests never use real provider keys (tests/setup/no-local-env.ts).
    setupFiles: ["tests/setup/no-local-env.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    exclude: [
      "**/node_modules/**",
      "node_modules/**",
      "backend/node_modules/**",
      "prototype/**",
      "tests/e2e/**",
      "tests/browser/**",
    ],
  },
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./frontend/src"),
      "@agencyos/contracts": path.resolve(__dirname, "./packages/contracts/src"),
      "@agencyos/validation": path.resolve(__dirname, "./packages/validation/src"),
      "@agencyos/config": path.resolve(__dirname, "./packages/config/src"),
      "@agencyos/utils": path.resolve(__dirname, "./packages/utils/src"),
    },
  },
});
