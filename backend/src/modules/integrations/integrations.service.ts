import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { HttpError } from "../../common/http-error.js";
import { complianceFacts } from "../../common/compliance.js";
import { sendTelegram, telegramConfigured } from "../../integrations/telegram.js";

/**
 * CONNECTED: a live check succeeded just now.
 * CONFIGURED: a credential is set but was not checked live (a check could cost money or send data).
 * NOT_CONFIGURED: the credential is missing, so the feature is off.
 * FAILED: a live check ran and failed.
 * NOT_USED: no code in AgencyOS uses this provider yet.
 */
export type IntegrationStatus = "CONNECTED" | "CONFIGURED" | "NOT_CONFIGURED" | "FAILED" | "NOT_USED";

export interface IntegrationResult {
  id: string;
  provider: string;
  category: "Database" | "AI" | "Maps" | "Payments" | "Automation" | "Email" | "Notifications";
  status: IntegrationStatus;
  /** What this enables in AgencyOS. */
  usedFor: string;
  /** Environment variables involved (names only, never values). */
  env: string[];
  message: string;
  latencyMs?: number;
  checkedAt: string;
}

const hasValue = (v?: string) => Boolean(v && v.trim().length > 10 && !/placeholder|your_|changeme/i.test(v));
const now = () => new Date().toISOString();

async function timed(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; ms: number }> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    return { ok: res.ok, status: res.status, ms: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

async function checkDatabase(): Promise<IntegrationResult> {
  const base = {
    id: "database",
    provider: "Postgres (Supabase)",
    category: "Database" as const,
    usedFor: "All stored data",
    env: ["DATABASE_URL"],
  };
  const start = Date.now();
  try {
    const db = await getDb();
    await db.query("select 1");
    return {
      ...base,
      status: "CONNECTED",
      latencyMs: Date.now() - start,
      message: db.kind === "pg" ? "Postgres answered select 1." : "Local PGlite database answered select 1 (this is not Supabase).",
      checkedAt: now(),
    };
  } catch (err) {
    return { ...base, status: "FAILED", message: `Database check failed (${(err as Error)?.name ?? "error"}).`, checkedAt: now() };
  }
}

/** Lists models: free, sends no prompt, proves the key works. */
async function checkGemini(live: boolean): Promise<IntegrationResult> {
  const key = process.env.GEMINI_API_KEY;
  const base = { id: "gemini", provider: "Google Gemini", category: "AI" as const, usedFor: "Agent summaries (optional)", env: ["GEMINI_API_KEY"] };
  if (!hasValue(key)) return { ...base, status: "NOT_CONFIGURED", message: "No key: agents use deterministic logic only.", checkedAt: now() };
  if (!live) return { ...base, status: "CONFIGURED", message: "Key is set; not checked.", checkedAt: now() };
  try {
    const r = await timed(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(key!)}`);
    return r.ok
      ? { ...base, status: "CONNECTED", latencyMs: r.ms, message: "Key accepted (model list returned).", checkedAt: now() }
      : { ...base, status: "FAILED", latencyMs: r.ms, message: `Gemini rejected the key (HTTP ${r.status}).`, checkedAt: now() };
  } catch {
    return { ...base, status: "FAILED", message: "Gemini could not be reached.", checkedAt: now() };
  }
}

async function checkOpenAI(live: boolean): Promise<IntegrationResult> {
  const key = process.env.OPENAI_API_KEY;
  const base = { id: "openai", provider: "OpenAI", category: "AI" as const, usedFor: "Agent summaries (fallback)", env: ["OPENAI_API_KEY"] };
  if (!hasValue(key)) return { ...base, status: "NOT_CONFIGURED", message: "No key set.", checkedAt: now() };
  if (!live) return { ...base, status: "CONFIGURED", message: "Key is set; not checked.", checkedAt: now() };
  try {
    const r = await timed("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` } });
    return r.ok
      ? { ...base, status: "CONNECTED", latencyMs: r.ms, message: "Key accepted (model list returned).", checkedAt: now() }
      : { ...base, status: "FAILED", latencyMs: r.ms, message: `OpenAI rejected the key (HTTP ${r.status}).`, checkedAt: now() };
  } catch {
    return { ...base, status: "FAILED", message: "OpenAI could not be reached.", checkedAt: now() };
  }
}

/** Sends one test message to the founder's own chat (the only recipient Telegram is used for). */
async function checkTelegram(): Promise<IntegrationResult> {
  const base = configOnly().find((p) => p.id === "telegram")!;
  if (!telegramConfigured()) return base;
  const start = Date.now();
  const r = await sendTelegram("AgencyOS test message: Telegram alerts are working.");
  return r.sent
    ? { ...base, status: "CONNECTED", latencyMs: Date.now() - start, message: "Test message sent to your chat.", checkedAt: now() }
    : {
        ...base,
        status: "FAILED",
        message: r.reason === "rejected" ? `Telegram refused the message (HTTP ${r.status}); check the token and chat ID.` : "Telegram could not be reached.",
        checkedAt: now(),
      };
}

function configOnly(): IntegrationResult[] {
  const maps = hasValue(process.env.GOOGLE_MAPS_SERVER_KEY) || hasValue(process.env.GOOGLE_MAPS_API_KEY);
  const stripe = hasValue(process.env.STRIPE_WEBHOOK_SECRET);
  const n8nUrl = Boolean(process.env.N8N_WEBHOOK_URL?.startsWith("http"));
  const n8nSecret = hasValue(process.env.N8N_WEBHOOK_SECRET);
  return [
    {
      id: "google_places",
      provider: "Google Places API (New)",
      category: "Maps",
      status: maps ? "CONFIGURED" : "NOT_CONFIGURED",
      usedFor: "Business discovery in Map Explorer",
      env: ["GOOGLE_MAPS_SERVER_KEY"],
      message: maps
        ? "Key is set. Not checked live, because every Places request is billed; a search will show whether it works."
        : "No key: Map Explorer cannot search for businesses.",
      checkedAt: now(),
    },
    {
      id: "stripe_webhook",
      provider: "Stripe webhook",
      category: "Payments",
      status: stripe ? "CONFIGURED" : "NOT_CONFIGURED",
      usedFor: "Marking invoices paid from Stripe events",
      env: ["STRIPE_WEBHOOK_SECRET"],
      message: stripe
        ? "Signing secret set: signed events to /api/v1/billing/webhook are accepted."
        : "No signing secret: the webhook refuses every event (503). Online payment links are not built.",
      checkedAt: now(),
    },
    {
      id: "n8n",
      provider: "n8n",
      category: "Automation",
      status: n8nSecret ? "CONFIGURED" : "NOT_CONFIGURED",
      usedFor: "Signed inbound webhooks (audits, prospect sync) and outbound workflow triggers",
      env: ["N8N_WEBHOOK_SECRET", "N8N_WEBHOOK_URL"],
      message: !n8nSecret
        ? "No secret: n8n webhooks are refused (503) and workflows cannot be triggered."
        : n8nUrl
          ? "Secret and URL set: inbound webhooks accepted; workflow triggers are sent signed."
          : "Secret set: inbound webhooks accepted. N8N_WEBHOOK_URL is missing, so workflows cannot be triggered.",
      checkedAt: now(),
    },
    {
      id: "telegram",
      provider: "Telegram",
      category: "Notifications",
      status: telegramConfigured() ? "CONFIGURED" : "NOT_CONFIGURED",
      usedFor: "Daily discovery summary to your own Telegram chat",
      env: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"],
      message: telegramConfigured()
        ? "Bot token and chat ID set. \"Test\" sends one message to that chat."
        : "Not set: the daily summary is not sent (the runs still show on the Daily discovery page).",
      checkedAt: now(),
    },
    {
      id: "email",
      provider: "Email sending",
      category: "Email",
      status: "NOT_USED",
      usedFor: "Outreach (not built)",
      env: [],
      message: "AgencyOS has no email send path yet. Nothing is sent, whatever keys are set.",
      checkedAt: now(),
    },
  ];
}

export class IntegrationsService {
  /** Configuration status for every provider; the database is checked live (cheap and local). */
  static async listIntegrations(): Promise<IntegrationResult[]> {
    return [await checkDatabase(), await checkGemini(false), await checkOpenAI(false), ...configOnly()];
  }

  /** Runs the live checks that are free and send no data: database, Gemini, OpenAI. */
  static async testProvider(providerId: string): Promise<IntegrationResult> {
    switch (providerId) {
      case "database":
        return checkDatabase();
      case "gemini":
        return checkGemini(true);
      case "openai":
        return checkOpenAI(true);
      case "telegram":
        return checkTelegram();
      default: {
        const found = configOnly().find((p) => p.id === providerId);
        if (!found) throw new HttpError(404, "Unknown provider", "UNKNOWN_PROVIDER");
        return found; // no free live check exists; report configuration only
      }
    }
  }

  static async getDiagnostics() {
    const providers = await this.listIntegrations();
    const stripe = hasValue(process.env.STRIPE_WEBHOOK_SECRET);
    const n8n = hasValue(process.env.N8N_WEBHOOK_SECRET);
    return {
      providers,
      webhooks: [
        { path: "/api/v1/billing/webhook", service: "Stripe", accepting: stripe, note: stripe ? "Verifies signature and timestamp" : "Refuses all events: secret not set" },
        { path: "/api/v1/n8n/webhook/lead-audit", service: "n8n audit results", accepting: n8n, note: n8n ? "Verifies HMAC over the raw body" : "Refuses all events: secret not set" },
        { path: "/api/v1/n8n/webhook/prospect-sync", service: "n8n prospect sync", accepting: n8n, note: n8n ? "Verifies HMAC over the raw body" : "Refuses all events: secret not set" },
        { path: "/api/v1/n8n/webhook/discovery-tick", service: "Daily discovery wake-up", accepting: n8n, note: n8n ? "Verifies HMAC over the raw body" : "Refuses all events: secret not set" },
      ],
      compliance: complianceFacts(),
      inspectedAt: now(),
    };
  }
}
