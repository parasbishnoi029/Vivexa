import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { logger } from "./logger";

const UNCONFIGURED_PLACEHOLDER_URL = "https://placeholder.supabase.invalid";
let warnedUnconfigured = false;

export function getSupabaseEnvUrl(): string | undefined {
  const val = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ""
  ).trim();
  return val || undefined;
}

export function getSupabaseEnvKey(preferServiceRole = false): string | undefined {
  if (preferServiceRole) {
    const adminVal = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ""
    ).trim();
    return adminVal || undefined;
  }
  const anonVal = (
    process.env.SUPABASE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ""
  ).trim();
  return anonVal || undefined;
}

export function isSupabaseEnvConfigured(): boolean {
  return Boolean(getSupabaseEnvUrl() && getSupabaseEnvKey(false));
}

export function isStrictPostgresOnly(): boolean {
  return process.env.STRICT_POSTGRES_ONLY === "true";
}

/**
 * Centralized Supabase client factory.
 * Eliminates scattered hardcoded placeholder URLs across server routers.
 * When Supabase env vars are absent, returns a non-routable `.invalid` client
 * so Pure Postgres mode boots cleanly without ever hitting a real external domain.
 */
export function createConfiguredSupabaseClient(options?: {
  preferServiceRole?: boolean;
  persistSession?: boolean;
  autoRefreshToken?: boolean;
}): SupabaseClient {
  const url = getSupabaseEnvUrl();
  const key = getSupabaseEnvKey(Boolean(options?.preferServiceRole));

  if (!url || !key) {
    if (!warnedUnconfigured && !isStrictPostgresOnly()) {
      warnedUnconfigured = true;
      logger.info(
        { supabaseConfigured: false, strictPostgresOnly: isStrictPostgresOnly() },
        "Supabase env vars not set; centralized stub client active (Pure Postgres mode recommended)"
      );
    }
    return createClient(url || UNCONFIGURED_PLACEHOLDER_URL, key || "unconfigured", {
      auth: {
        persistSession: options?.persistSession ?? false,
        autoRefreshToken: options?.autoRefreshToken ?? false,
      },
    });
  }

  return createClient(url, key, {
    auth: {
      persistSession: options?.persistSession ?? false,
      autoRefreshToken: options?.autoRefreshToken ?? false,
    },
  });
}

export function createScopedSupabaseClient(
  overrideUrl?: string,
  overrideKey?: string,
  extraOptions?: Parameters<typeof createClient>[2]
): SupabaseClient {
  const url = (overrideUrl || "").trim() || getSupabaseEnvUrl() || UNCONFIGURED_PLACEHOLDER_URL;
  const key = (overrideKey || "").trim() || getSupabaseEnvKey(false) || "unconfigured";
  return createClient(url, key, extraOptions);
}
