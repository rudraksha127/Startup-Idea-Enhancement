import { DiscoveryService } from "./discovery.service.js";

/**
 * In-process timer for daily discovery (decision D-discovery). It only calls DiscoveryService.tick,
 * which is idempotent, so a restart, a second instance or the signed wake-up webhook
 * (POST /api/v1/n8n/webhook/discovery-tick) can never run a search twice in a day.
 *
 * Not started under tests, nor when DISCOVERY_ENABLED=false.
 */
const TEN_MINUTES = 10 * 60 * 1000;
let timer: NodeJS.Timeout | null = null;
let busy = false;

export function discoveryEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.NODE_ENV === "test") return false;
  return (env.DISCOVERY_ENABLED ?? "true").trim().toLowerCase() !== "false";
}

export async function runTickOnce(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await DiscoveryService.tick();
  } catch (err) {
    console.error(`[Discovery] tick failed: ${(err as Error)?.message ?? "error"}`);
  } finally {
    busy = false;
  }
}

export function startDiscoveryScheduler(): boolean {
  if (timer || !discoveryEnabled()) return false;
  timer = setInterval(() => void runTickOnce(), TEN_MINUTES);
  timer.unref();
  setTimeout(() => void runTickOnce(), 30_000).unref(); // first check shortly after boot
  return true;
}

export function stopDiscoveryScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
