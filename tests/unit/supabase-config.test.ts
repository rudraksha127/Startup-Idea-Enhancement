// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  parseSupabaseConfig,
  SupabaseConfigError,
} from "../../backend/src/infrastructure/persistence/supabase/supabase.config";

// Obviously fake placeholder, long enough to pass the length check. Not a real key.
const FAKE_KEY = "test-service-role-placeholder-value";

describe("parseSupabaseConfig", () => {
  it("accepts a valid URL and key", () => {
    expect(
      parseSupabaseConfig({ SUPABASE_URL: " https://abc.supabase.co ", SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY })
    ).toEqual({ url: "https://abc.supabase.co", serviceRoleKey: FAKE_KEY });
  });

  it("fails loudly when settings are missing", () => {
    expect(() => parseSupabaseConfig({})).toThrow(SupabaseConfigError);
    expect(() => parseSupabaseConfig({})).toThrow(/SUPABASE_URL is not set.*SUPABASE_SERVICE_ROLE_KEY is not set/);
  });

  it("treats blank values as missing", () => {
    expect(() => parseSupabaseConfig({ SUPABASE_URL: "  ", SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY })).toThrow(
      /SUPABASE_URL is not set/
    );
  });

  it("rejects a malformed URL and a truncated key", () => {
    expect(() => parseSupabaseConfig({ SUPABASE_URL: "abc.supabase.co", SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY })).toThrow(
      /must be a full URL/
    );
    expect(() =>
      parseSupabaseConfig({ SUPABASE_URL: "https://abc.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "short" })
    ).toThrow(/looks truncated/);
  });

  it("never echoes the key in error messages", () => {
    try {
      parseSupabaseConfig({ SUPABASE_URL: "nope", SUPABASE_SERVICE_ROLE_KEY: FAKE_KEY });
    } catch (err) {
      expect(String(err)).not.toContain(FAKE_KEY);
    }
  });
});
