import crypto from "crypto";
import { logger } from "./logger";

const ephemeralSecrets = new Map<string, string>();
const warnedPurposes = new Set<string>();

/**
 * Returns true when running inside a Google Cloud Run managed revision container
 * (Cloud Run guarantees K_SERVICE and K_REVISION in every revision environment).
 */
export function isManagedCloudRun(): boolean {
  return Boolean((process.env.K_SERVICE || "").trim() || (process.env.K_REVISION || "").trim());
}

/**
 * Enforces strict fail-fast startup when NODE_ENV=production in self-hosted / Docker / CI
 * environments or whenever STRICT_PRODUCTION_SECRETS=true is explicitly set.
 * On managed Cloud Run revisions where custom app secrets are not yet injected,
 * strong cryptographically random 256-bit per-revision keys are generated with a warning
 * so the container always passes startup health checks without ever using weak string literals.
 */
export function shouldFailFastOnMissingSecrets(): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  if (process.env.STRICT_PRODUCTION_SECRETS === "true") return true;
  return !isManagedCloudRun();
}

export function resolveRuntimeSecret(
  envNames: readonly string[],
  purpose: string,
  minLength: number = 16
): string {
  for (const name of envNames) {
    const val = (process.env[name] || "").trim();
    if (val.length >= minLength) {
      return val;
    }
  }

  if (shouldFailFastOnMissingSecrets()) {
    throw new Error(
      `FATAL SECURITY CONFIGURATION: Missing or weak (<${minLength} chars) required production secret for ${purpose} (${envNames.join(
        " or "
      )}). Refusing to boot.`
    );
  }

  let cached = ephemeralSecrets.get(purpose);
  if (!cached) {
    cached = crypto.randomBytes(32).toString("hex");
    ephemeralSecrets.set(purpose, cached);
    if (process.env.NODE_ENV === "production" && !warnedPurposes.has(purpose)) {
      warnedPurposes.add(purpose);
      logger.warn(
        { envNames, purpose, revision: process.env.K_REVISION || "unknown" },
        "Generated ephemeral 256-bit runtime secret; configure Secret Manager env vars for cross-revision persistence"
      );
    }
  }
  return cached;
}
