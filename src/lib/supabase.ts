import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { clientLogger } from "./clientLogger";

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || import.meta.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

if (!isSupabaseConfigured) {
  clientLogger.info("auth_mode_pure_postgres", {
    message: "External Supabase env vars absent; using Vivexa Pure Postgres session auth.",
  });
}

export function isAuthNetworkError(err: unknown): boolean {
  if (!err) return false;
  const msg = String((err as { message?: unknown })?.message || err).toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("err_name_not_resolved") ||
    msg.includes("enotfound") ||
    msg.includes("fetch")
  );
}

/**
 * Non-network stub client used when Pure Postgres mode is active (no Supabase env vars).
 * Prevents bogus DNS lookups against nonexistent URLs.
 */
function createDisabledSupabaseStub(): SupabaseClient {
  const errResult = { data: null, error: { message: "Supabase disabled (Pure Postgres mode active)." } };
  const authStub = {
    getSession: async () => ({ data: { session: null }, error: null }),
    getUser: async () => ({ data: { user: null }, error: null }),
    signInWithPassword: async () => errResult,
    signUp: async () => errResult,
    signOut: async () => ({ error: null }),
    resetPasswordForEmail: async () => errResult,
    updateUser: async () => errResult,
    refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
    onAuthStateChange: () => ({
      data: { subscription: { unsubscribe: () => {} } },
    }),
  };

  const queryStub = (): unknown =>
    new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === "then") {
            return (resolve: (val: unknown) => void) => resolve(errResult);
          }
          return () => queryStub();
        },
      }
    );

  return {
    auth: authStub,
    from: () => queryStub(),
    rpc: async () => errResult,
    storage: { from: () => queryStub() },
    channel: () => ({
      on: function () { return this; },
      subscribe: () => ({ unsubscribe: () => {} }),
      unsubscribe: async () => "ok",
    }),
  } as unknown as SupabaseClient;
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : createDisabledSupabaseStub();
