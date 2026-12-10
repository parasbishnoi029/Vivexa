import { ServerStateStore } from "../services/ServerStateStore";

const ADMIN_ROLE_SET = new Set([
  "admin",
  "super admin",
  "superadmin",
  "owner",
]);

/**
 * Resolves configured bootstrap admin emails from the ADMIN_EMAILS environment variable
 * plus authoritative bootstrap admin overrides stored in ServerStateStore.
 */
export function getConfiguredAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || "";
  const emails = new Set(
    raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
  for (const defaultAdmin of ServerStateStore.getDefaultAdminEmails()) {
    emails.add(defaultAdmin);
  }
  return emails;
}

/**
 * Checks whether a given role string grants administrative privileges.
 */
export function isAdminRoleString(role?: string | null): boolean {
  if (!role) return false;
  return ADMIN_ROLE_SET.has(String(role).trim().toLowerCase());
}

/**
 * Authoritative server-side admin check using RBAC role overrides, session role metadata,
 * or explicitly configured admin emails.
 */
export function isUserAdmin(user: any): boolean {
  if (!user) return false;

  const override = ServerStateStore.getEffectiveUserOverride(user.id, user.email);
  const resolvedRole =
    override?.role ||
    user.role ||
    user.user_metadata?.role ||
    user.app_metadata?.role ||
    "";

  if (isAdminRoleString(resolvedRole)) {
    return true;
  }

  const email = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  if (email && getConfiguredAdminEmails().has(email)) {
    return true;
  }

  return false;
}

/**
 * Checks whether an email is explicitly listed in ADMIN_EMAILS or bootstrap admin overrides.
 */
export function isConfiguredAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return getConfiguredAdminEmails().has(email.trim().toLowerCase());
}
