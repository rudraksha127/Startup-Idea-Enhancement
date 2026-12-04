import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

/**
 * Keeps the developer's local `.env` (real provider keys) out of tests.
 *
 * The API calls dotenv.config() on import; dotenv never overrides a variable that is already set.
 * Every key in the local .env is set to "" here first, so tests run on the same defaults as CI
 * (mock providers, no keys) and can never call Google, an AI provider, Resend or Stripe for real.
 * Values set by the shell (for example in CI) are left alone. Only key names are read.
 */
const file = path.resolve(process.cwd(), ".env");
if (fs.existsSync(file)) {
  for (const key of Object.keys(dotenv.parse(fs.readFileSync(file)))) {
    if (!(key in process.env)) process.env[key] = "";
  }
}
