import {
  Users,
  Send,
  Building,
  Layers,
  RefreshCw,
  UserCheck,
  Network,
  Download,
  Filter,
  ShieldCheck,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserRecord, PendingInvite } from "@/components/admin/AdminUserTypes";

interface AdminUsersSecondaryTabsProps {
  activeTab: "users" | "workspace_members" | "invitations" | "audit" | "org" | "email_logs";
  isLoading: boolean;
  users: UserRecord[];
  workspaceMembers: any[];
  emailLogs: any[];
  invitations: PendingInvite[];
  auditLogs: any[];
  onRefresh: () => void;
  onOpenInviteModal: () => void;
}

export function AdminUsersSecondaryTabs({
  activeTab,
  isLoading,
  users,
  workspaceMembers,
  emailLogs,
  invitations,
  auditLogs,
  onRefresh,
  onOpenInviteModal,
}: AdminUsersSecondaryTabsProps) {
  if (activeTab === "workspace_members") {
    return (
      <div className="p-0 overflow-hidden space-y-4">
        <div className="p-6 border-b border-zinc-800/60 bg-[#09090b]/20 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
              <Building className="h-5 w-5 text-zinc-200" /> Workspace Members Registry
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Displays user access scoped to specific workspaces. Synchronized with database membership tables.
            </p>
          </div>
        </div>

        <Card className="bg-[#111114] border-zinc-800 overflow-hidden rounded-2xl shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#09090b]/50 border-b border-zinc-800">
                <tr className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                  <th className="px-6 py-4">Workspace context</th>
                  <th className="px-6 py-4">Identity context</th>
                  <th className="px-6 py-4">Workspace Role</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4">Date Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/40">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={5} className="px-6 py-8">
                        <Skeleton className="h-10 w-full bg-zinc-800/40" />
                      </td>
                    </tr>
                  ))
                ) : workspaceMembers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-zinc-500">
                      No workspace memberships found in database.
                    </td>
                  </tr>
                ) : (
                  workspaceMembers.map((member) => (
                    <tr key={member.id} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center shrink-0">
                            <Layers className="h-4 w-4 text-zinc-200" />
                          </div>
                          <div>
                            <span className="text-sm font-bold text-zinc-50 block">{member.workspace_name}</span>
                            <span className="text-[10px] text-zinc-400 font-mono">
                              ID: {member.workspace_id?.slice(0, 8)}...
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden shrink-0">
                            {member.avatar_url ? (
                              <img
                                loading="lazy"
                                src={member.avatar_url}
                                referrerPolicy="no-referrer"
                                alt={member.full_name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <Users className="h-4 w-4 text-zinc-400" />
                            )}
                          </div>
                          <div>
                            <span className="text-sm font-semibold text-zinc-50 block leading-none">{member.full_name}</span>
                            <span className="text-xs text-zinc-400 mt-1 block">{member.email}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-zinc-900 text-zinc-200 border border-zinc-700">
                          {member.role}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase border ${
                            member.status === "active"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                              : "bg-slate-500/10 text-zinc-400 border-slate-500/20"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              member.status === "active" ? "bg-emerald-400" : "bg-slate-400"
                            } animate-pulse`}
                          />
                          {member.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs font-mono text-zinc-400">
                        {new Date(member.created_at).toLocaleDateString(undefined, { dateStyle: "medium" })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (activeTab === "email_logs") {
    return (
      <div className="p-0 overflow-hidden space-y-4">
        <div className="p-6 border-b border-zinc-800/60 bg-[#09090b]/20 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
              <Send className="h-5 w-5 text-zinc-200" /> Email Delivery Tracker
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Monitor system notifications, corporate invitations, and automated analytical summaries dispatched by the Vivexa platform.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={onRefresh} size="sm" variant="outline" className="bg-[#09090b] border-zinc-800 h-9 px-3 gap-2">
              <RefreshCw className="h-3.5 w-3.5" /> Reload logs
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: "Total Dispatched", count: emailLogs.length, color: "text-zinc-200", border: "border-l-indigo-500" },
            {
              label: "Delivered Successfully",
              count: emailLogs.filter((l) => l.status === "delivered" || l.status === "sent").length,
              color: "text-emerald-400",
              border: "border-l-emerald-500",
            },
            {
              label: "Queue Processing",
              count: emailLogs.filter((l) => l.status === "queued").length,
              color: "text-amber-400",
              border: "border-l-amber-500",
            },
            {
              label: "Bounces & Failures",
              count: emailLogs.filter((l) => l.status === "failed").length,
              color: "text-rose-400",
              border: "border-l-rose-500",
            },
          ].map((stat, i) => (
            <Card key={i} className={`bg-[#111114] border-zinc-800 p-4 hover:bg-zinc-800/60 transition-all border-l-4 ${stat.border}`}>
              <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider block">{stat.label}</span>
              <span className={`text-2xl font-black mt-1 block ${stat.color}`}>{stat.count.toLocaleString()}</span>
            </Card>
          ))}
        </div>

        <Card className="bg-[#111114] border-zinc-800 overflow-hidden rounded-2xl shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#09090b]/50 border-b border-zinc-800">
                <tr className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                  <th className="px-6 py-4">Recipient Identity</th>
                  <th className="px-6 py-4">Notification Template</th>
                  <th className="px-6 py-4">Delivery Status</th>
                  <th className="px-6 py-4">Carrier & Msg ID</th>
                  <th className="px-6 py-4">Dispatch Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/40">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={5} className="px-6 py-8">
                        <Skeleton className="h-10 w-full bg-zinc-800/40" />
                      </td>
                    </tr>
                  ))
                ) : emailLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-12 text-center text-zinc-500">
                      No email transmission logs recorded in database yet.
                    </td>
                  </tr>
                ) : (
                  emailLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center shrink-0">
                            <UserCheck className="h-4 w-4 text-zinc-200" />
                          </div>
                          <div>
                            <span className="text-sm font-bold text-zinc-50 block">{log.recipient}</span>
                            <span className="text-[10px] text-zinc-400">Sender: {log.sender}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono capitalize">
                          {log.template.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase border w-fit ${
                              log.status === "delivered" || log.status === "sent"
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                : log.status === "failed"
                                ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
                                : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                log.status === "delivered" || log.status === "sent"
                                  ? "bg-emerald-400"
                                  : log.status === "failed"
                                  ? "bg-rose-400"
                                  : "bg-amber-400"
                              } ${log.status === "queued" ? "animate-pulse" : ""}`}
                            />
                            {log.status}
                          </span>
                          {log.failed_reason && (
                            <span className="text-[10px] text-rose-400 max-w-xs truncate block font-mono" title={log.failed_reason}>
                              Reason: {log.failed_reason}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-xs">
                          <span className="text-zinc-50 block font-semibold">{log.provider || "Resend"}</span>
                          <span className="text-[10px] text-zinc-400 font-mono block truncate max-w-[150px]">
                            {log.provider_message_id || "N/A"}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-xs font-mono text-zinc-400">{new Date(log.created_at).toLocaleString()}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  if (activeTab === "invitations") {
    return (
      <div className="p-0 overflow-hidden">
        <div className="p-6 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h3 className="text-xl font-bold text-zinc-50">External Invitations Repository</h3>
            <p className="text-sm text-zinc-400">Manage pending access requests and external collaborator invites.</p>
          </div>
          <Button onClick={onOpenInviteModal} className="bg-zinc-100 text-zinc-950 font-bold h-10 px-6 rounded-xl">
            Send New Enterprise Invite
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#09090b]/30 border-b border-zinc-800">
              <tr className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                <th className="px-6 py-4">Recipient Identity</th>
                <th className="px-6 py-4">Role Assigned</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4">Expires At</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/40">
              {invitations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-zinc-500">
                    No pending invitations found in directory.
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => (
                  <tr key={inv.id} className="hover:bg-zinc-800/20 transition-colors">
                    <td className="px-6 py-4 font-bold text-zinc-50">{inv.email}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded bg-zinc-900 text-zinc-200 border border-zinc-700 text-[10px] font-black uppercase">
                        {inv.role}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px] font-black uppercase">
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-zinc-500 font-mono text-xs">
                      {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : "N/A"}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="ghost" className="h-8 px-3 text-[10px] font-bold text-zinc-200">
                          Resend
                        </Button>
                        <Button variant="ghost" className="h-8 px-3 text-[10px] font-bold text-rose-400">
                          Cancel
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (activeTab === "org") {
    return (
      <div className="p-8 space-y-6">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h3 className="text-xl font-bold text-zinc-50">Live Organization & Workspace Map</h3>
            <p className="text-sm text-zinc-400">
              Structural breakdown of live organizations, workspaces, and team members from database.
            </p>
          </div>
          <Button variant="outline" className="bg-[#09090b] border-zinc-800 text-xs h-9" onClick={onRefresh}>
            <RefreshCw className="h-4 w-4 mr-2 text-zinc-200" /> Refresh Hierarchy
          </Button>
        </div>

        {users.length === 0 ? (
          <div className="text-center py-16 bg-[#09090b]/40 rounded-2xl border border-zinc-800">
            <Network className="h-12 w-12 text-zinc-600 mx-auto mb-3" />
            <h4 className="text-zinc-50 font-bold text-base">No organization members found</h4>
            <p className="text-xs text-zinc-400 mt-1">Register or invite users to populate the organization hierarchy.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from(new Set(users.map((u) => u.workspace || "Vivexa Enterprise HQ"))).map((wsName) => {
              const wsMembers = users.filter((u) => (u.workspace || "Vivexa Enterprise HQ") === wsName);
              return (
                <Card key={wsName} className="bg-[#09090b]/40 border-zinc-800 p-6 hover:border-zinc-700 transition-all">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-lg font-black text-zinc-50">{wsName}</h4>
                    <span className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] font-bold text-zinc-200">
                      {wsMembers.length} {wsMembers.length === 1 ? "Member" : "Members"}
                    </span>
                  </div>
                  <div className="space-y-3">
                    <div className="text-[10px] text-zinc-500 uppercase font-bold tracking-widest">Workspace Personnel</div>
                    {wsMembers.map((m) => (
                      <div key={m.id} className="flex items-center justify-between p-3 rounded-xl bg-[#111114] border border-zinc-800">
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 rounded-lg bg-zinc-800/80 border border-zinc-700 flex items-center justify-center text-xs text-zinc-200 font-bold">
                            {m.full_name?.substring(0, 2).toUpperCase() || "UE"}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-zinc-50">{m.full_name}</div>
                            <div className="text-[10px] text-zinc-400">{m.email}</div>
                          </div>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 font-semibold">{m.role}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (activeTab === "audit") {
    return (
      <div className="p-0">
        <div className="p-6 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h3 className="text-xl font-bold text-zinc-50">Security Compliance & Audit Registry</h3>
            <p className="text-sm text-zinc-400">Immutable record of all administrative identity and access operations.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="bg-[#09090b] border-zinc-800 text-xs">
              <Download className="h-4 w-4 mr-2" /> Export Logs
            </Button>
            <Button variant="outline" className="bg-[#09090b] border-zinc-800 text-xs">
              <Filter className="h-4 w-4 mr-2" /> Advanced Filter
            </Button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#09090b]/30 border-b border-zinc-800">
              <tr className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                <th className="px-6 py-4">Timestamp</th>
                <th className="px-6 py-4">Actor</th>
                <th className="px-6 py-4">Operation</th>
                <th className="px-6 py-4">Resource Context</th>
                <th className="px-6 py-4">Integrity</th>
                <th className="px-6 py-4">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/40 text-xs">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-zinc-500">
                    No audit events have been recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log, i) => (
                  <tr key={log.id || i} className="hover:bg-zinc-800/20 transition-colors">
                    <td className="px-6 py-4 text-zinc-500 font-mono">
                      {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
                    </td>
                    <td className="px-6 py-4 font-bold text-zinc-50">{log.user_email || log.user_id || "System"}</td>
                    <td className="px-6 py-4">
                      <span className="px-2 py-0.5 rounded text-[9px] font-black tracking-tighter bg-zinc-900 text-zinc-200 border border-zinc-700">
                        {log.action || "EVENT"}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-zinc-300">{log.resource_type || "system"}</span>
                        <span className="text-[10px] text-zinc-500">{log.resource_id || "—"}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <ShieldCheck className="h-4 w-4 text-emerald-500" />
                    </td>
                    <td className="px-6 py-4 text-zinc-500 font-mono">{log.ip_address || "N/A"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return null;
}
