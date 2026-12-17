import fs from "node:fs";
import path from "node:path";

/**
 * Clears `frontend/.next` only when it contains a production `BUILD_ID` from `next build`.
 * Prevents Next.js 16 Turbopack `HMR hash mismatch` full-page reload loops during `next dev`.
 */
const nextDir = path.resolve("frontend/.next");
if (fs.existsSync(path.join(nextDir, "BUILD_ID"))) {
  fs.rmSync(nextDir, { recursive: true, force: true });
}
