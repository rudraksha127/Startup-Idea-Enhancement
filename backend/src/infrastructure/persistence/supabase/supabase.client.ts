import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseSupabaseConfig } from "./supabase.config.js";

let client: SupabaseClient | null = null;

/**
 * Lazily creates the server-side Supabase client. Configuration is validated on first use,
 * so a missing or malformed setting fails the request loudly instead of degrading to memory.
 */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const config = parseSupabaseConfig(process.env);
  client = createClient(config.url, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    db: { schema: "public" },
  });
  return client;
}

/** Test hook: drop the cached client so the next call re-reads the environment. */
export function resetSupabaseClientForTests(): void {
  client = null;
}
