export const ROLE_OPTIONS: Array<{
  value: "admin" | "analyst" | "viewer";
  label: string;
  summary: string;
}> = [
  {
    value: "admin",
    label: "Admin",
    summary: "Manage team members, roles, invites, settings, and all shared analytics assets.",
  },
  {
    value: "analyst",
    label: "Analyst",
    summary: "Upload datasets, create projects, run SQL/Python notebooks, forecasts, and publish reports.",
  },
  {
    value: "viewer",
    label: "Viewer",
    summary: "Read-only access to shared datasets, projects, notebooks, forecasts, and signed reports.",
  },
];

export const TEAM_INDUSTRIES = [
  "Enterprise Analytics",
  "Finance & FP&A",
  "Product & Growth",
  "Operations & Supply Chain",
  "Sales & Revenue Ops",
  "Research & Data Science",
];

export const ACTION_LABELS: Record<string, string> = {
  ORGANIZATION_CREATED: "Organization created",
  ORGANIZATION_SETTINGS_UPDATED: "Organization settings updated",
  ORGANIZATION_DELETED: "Organization deleted",
  OWNERSHIP_TRANSFERRED: "Ownership transferred",
  MEMBER_INVITED: "Teammate invited",
  INVITATION_RESENT: "Invitation refreshed",
  INVITATION_REVOKED: "Invitation revoked",
  MEMBER_JOINED: "Member joined",
  MEMBER_ROLE_UPDATED: "Member role changed",
  MEMBER_REMOVED: "Member removed",
  MEMBER_LEFT: "Member left organization",
  EXECUTIVE_REPORT_SAVED: "Executive report saved",
  EXECUTIVE_REPORT_DELETED: "Executive report deleted",
  FORECAST_GENERATED: "Forecast generated",
};

export function formatRoleLabel(role?: string): string {
  const r = String(role || "").toLowerCase();
  if (r === "owner") return "Owner";
  if (r === "admin") return "Admin";
  if (r === "viewer") return "Viewer";
  return "Analyst";
}

export function getInitials(name?: string, email?: string): string {
  const src = (name && name.trim()) || (email && email.split("@")[0]) || "U";
  return src
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function formatAuditSummary(log: {
  action?: string;
  resource_type?: string;
  metadata?: Record<string, any>;
}): string {
  const meta = log?.metadata || {};
  switch (log?.action) {
    case "MEMBER_INVITED":
      return `Invited ${meta.email || "teammate"} as ${formatRoleLabel(meta.role)}`;
    case "INVITATION_RESENT":
      return `Rotated invite link for ${meta.email || "teammate"}`;
    case "INVITATION_REVOKED":
      return `Revoked pending invite for ${meta.email || "teammate"}`;
    case "MEMBER_JOINED":
      return `Joined organization as ${formatRoleLabel(meta.role)}`;
    case "MEMBER_ROLE_UPDATED":
      return `Updated member role to ${formatRoleLabel(meta.nextRole)}`;
    case "MEMBER_REMOVED":
      return `Removed ${meta.targetEmail || "member"} from organization`;
    case "MEMBER_LEFT":
      return "Left the organization";
    case "OWNERSHIP_TRANSFERRED":
      return `Transferred ownership to ${meta.newOwnerEmail || "new owner"}`;
    case "ORGANIZATION_SETTINGS_UPDATED":
      return `Updated profile (${meta.name || "organization"}${meta.industry ? ` · ${meta.industry}` : ""})`;
    case "ORGANIZATION_CREATED":
      return `Created ${meta.name || "team organization"}`;
    case "EXECUTIVE_REPORT_SAVED":
      return `Saved report "${meta.title || "Executive Briefing"}"`;
    case "FORECAST_GENERATED":
      return `Generated ${meta.model_name || "time-series"} forecast on ${meta.dataset_name || "dataset"}`;
    default:
      return log?.resource_type
        ? `${log.action || "Activity"} · ${log.resource_type}`
        : String(log?.action || "Activity");
  }
}
