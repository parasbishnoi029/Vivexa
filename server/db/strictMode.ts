/**
 * Centralized production database strictness guard.
 *
 * In production (NODE_ENV === "production"), strict Postgres-only mode defaults
 * to TRUE so multi-replica pods fail loudly with HTTP 503 on database outages
 * instead of silently diverging on process-local in-memory Maps.
 *
 * Explicitly setting STRICT_POSTGRES_ONLY=false opts out (not recommended for production).
 */
export function isStrictPostgresOnly(): boolean {
  const raw = process.env.STRICT_POSTGRES_ONLY;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return process.env.NODE_ENV === "production";
}
