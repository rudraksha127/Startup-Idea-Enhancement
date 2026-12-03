import { z } from "zod";

/**
 * Supabase connection settings for the Express API (ADR-007).
 *
 * The API is the only database client and uses the service-role key, which bypasses RLS.
 * Treat it as a root credential: server-side only, never shipped to the browser, never logged.
 */
const SupabaseEnvSchema = z.object({
  SUPABASE_URL: z
    .string({ required_error: "SUPABASE_URL is not set" })
    .url("SUPABASE_URL must be a full URL, e.g. https://<project-ref>.supabase.co"),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string({ required_error: "SUPABASE_SERVICE_ROLE_KEY is not set" })
    .min(20, "SUPABASE_SERVICE_ROLE_KEY looks truncated"),
});

export type SupabaseConfig = { url: string; serviceRoleKey: string };

export class SupabaseConfigError extends Error {
  constructor(issues: string[]) {
    super(`[Supabase] Invalid configuration: ${issues.join("; ")}`);
    this.name = "SupabaseConfigError";
  }
}

/** Parses Supabase settings from an env object. Throws SupabaseConfigError; never falls back. */
export function parseSupabaseConfig(env: Record<string, string | undefined>): SupabaseConfig {
  const result = SupabaseEnvSchema.safeParse({
    SUPABASE_URL: env.SUPABASE_URL?.trim() || undefined,
    SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY?.trim() || undefined,
  });
  if (!result.success) {
    throw new SupabaseConfigError(result.error.issues.map((i) => i.message));
  }
  return { url: result.data.SUPABASE_URL, serviceRoleKey: result.data.SUPABASE_SERVICE_ROLE_KEY };
}
