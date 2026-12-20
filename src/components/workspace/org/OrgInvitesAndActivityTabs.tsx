import React from "react";
import { Mail, UserPlus, Clock, Check, Copy, RotateCw, History } from "lucide-react";
import type { OrganizationInvitationRecord } from "@/lib/workspaceApi";
import { ACTION_LABELS, formatAuditSummary, formatRoleLabel } from "./orgHelpers";

interface OrgPendingInvitesTabProps {
  invitations: OrganizationInvitationRecord[];
  copiedId: string | null;
  busyActionId: string | null;
  onOpenInviteModal: () => void;
  onCopyLink: (url: string, key: string) => void;
  onResendInvite: (inv: OrganizationInvitationRecord) => void;
  onRevokeInvite: (inviteId: string) => void;
}

export function OrgPendingInvitesTab({
  invitations,
  copiedId,
  busyActionId,
  onOpenInviteModal,
  onCopyLink,
  onResendInvite,
  onRevokeInvite,
}: OrgPendingInvitesTabProps) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
      {invitations.length === 0 ? (
        <div className="py-12 px-6 text-center space-y-3">
          <Mail className="h-7 w-7 text-zinc-600 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-zinc-200">No pending invitations</p>
            <p className="text-xs text-zinc-500">
              Invite analysts or stakeholders to generate a secure, email-verified join link.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInviteModal}
            className="h-8 px-3.5 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Invite Teammate
          </button>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/60">
          {invitations.map((inv) => {
            const inviteUrl =
              inv.invite_url ||
              `${window.location.origin}/accept-invite?invite_id=${encodeURIComponent(inv.id)}&email=${encodeURIComponent(inv.email)}`;
            return (
              <div
                key={inv.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-900/30 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">{inv.email}</p>
                  <p className="text-[11px] text-zinc-500 flex items-center gap-2 flex-wrap">
                    <span className="text-zinc-300 font-medium">{formatRoleLabel(inv.role)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{inv.department || "Analytics"}</span>
                    {inv.expires_at && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="h-3 w-3" />
                          Expires {new Date(inv.expires_at).toLocaleDateString()}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onCopyLink(inviteUrl, inv.id)}
                    className="h-8 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {copiedId === inv.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-zinc-400" />
                        Copy Link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyActionId === inv.id}
                    onClick={() => onResendInvite(inv)}
                    className="h-8 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-300 hover:text-zinc-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCw className={`h-3 w-3 ${busyActionId === inv.id ? "animate-spin" : ""}`} />
                    Refresh Link
                  </button>
                  <button
                    type="button"
                    disabled={busyActionId === inv.id}
                    onClick={() => onRevokeInvite(inv.id)}
                    className="h-8 px-2.5 rounded-lg border border-zinc-800 hover:border-red-500/40 hover:bg-red-500/10 text-xs text-zinc-400 hover:text-red-300 transition-colors cursor-pointer"
                  >
                    Revoke
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface OrgActivityTabProps {
  auditLogs: Array<{
    id: string;
    action: string;
    resource_type?: string;
    user_email?: string;
    created_at?: string;
    metadata?: Record<string, any>;
  }>;
}

export function OrgActivityTab({ auditLogs }: OrgActivityTabProps) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
      {auditLogs.length === 0 ? (
        <div className="py-12 px-6 text-center space-y-2">
          <History className="h-7 w-7 text-zinc-600 mx-auto" />
          <p className="text-sm font-medium text-zinc-200">No recorded activity yet</p>
          <p className="text-xs text-zinc-500">
            Membership changes, role updates, settings edits, and published analytics assets appear here automatically.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-zinc-800/60">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-medium text-zinc-100 truncate">
                  {ACTION_LABELS[log.action] || log.action}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {formatAuditSummary(log)}
                  {log.user_email ? ` · by ${log.user_email}` : ""}
                </p>
              </div>
              <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
