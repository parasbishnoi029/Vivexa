import React from "react";
import { Search, Shield, Lock, ArrowRightLeft, Trash2 } from "lucide-react";
import type { OrganizationMemberRecord } from "@/lib/workspaceApi";
import { ROLE_OPTIONS, formatRoleLabel, getInitials } from "./orgHelpers";

interface OrgMembersTabProps {
  loading: boolean;
  members: OrganizationMemberRecord[];
  filteredMembers: OrganizationMemberRecord[];
  memberSearch: string;
  onMemberSearchChange: (val: string) => void;
  roleFilter: "all" | "admins" | "analyst" | "viewer";
  onRoleFilterChange: (val: "all" | "admins" | "analyst" | "viewer") => void;
  currentUserId?: string;
  canManage: boolean;
  isOwner: boolean;
  isPersonal: boolean;
  busyActionId: string | null;
  onRoleChange: (member: OrganizationMemberRecord, nextRole: "admin" | "analyst" | "viewer") => void;
  onRequestTransfer: (member: OrganizationMemberRecord) => void;
  onRequestRemove: (member: OrganizationMemberRecord) => void;
}

export function OrgMembersTab({
  loading,
  members,
  filteredMembers,
  memberSearch,
  onMemberSearchChange,
  roleFilter,
  onRoleFilterChange,
  currentUserId,
  canManage,
  isOwner,
  isPersonal,
  busyActionId,
  onRoleChange,
  onRequestTransfer,
  onRequestRemove,
}: OrgMembersTabProps) {
  return (
    <div className="space-y-6">
      {members.length > 1 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={memberSearch}
              onChange={(e) => onMemberSearchChange(e.target.value)}
              placeholder="Search members by name, email, or department..."
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
            />
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#111114] border border-zinc-800/80 self-start">
            {(
              [
                { id: "all", label: "All" },
                { id: "admins", label: "Owner & Admin" },
                { id: "analyst", label: "Analyst" },
                { id: "viewer", label: "Viewer" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onRoleFilterChange(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  roleFilter === tab.id ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800/80 text-[11px] font-medium text-zinc-500">
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Joined</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-zinc-500">
                    Loading organization members...
                  </td>
                </tr>
              ) : filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-zinc-500">
                    {memberSearch || roleFilter !== "all"
                      ? "No members match the active search or role filter."
                      : "No members found in this workspace."}
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member) => {
                  const isOwnerRow = Boolean(member.is_owner || member.role?.toLowerCase() === "owner");
                  const isSelf = member.user_id === currentUserId;
                  const normalizedRole = (member.role || "analyst").toLowerCase() as "admin" | "analyst" | "viewer";
                  return (
                    <tr key={member.id} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[11px] font-semibold text-zinc-200 shrink-0">
                            {getInitials(member.full_name, member.email)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-zinc-100 truncate">
                              {member.full_name || member.email.split("@")[0]}
                              {isSelf && <span className="ml-1.5 text-[11px] text-zinc-500 font-normal">· You</span>}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">{member.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {isOwnerRow ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-100">
                            <Lock className="h-3 w-3 text-zinc-400" />
                            Owner
                          </span>
                        ) : canManage ? (
                          <select
                            value={
                              normalizedRole === "admin" || normalizedRole === "viewer"
                                ? normalizedRole
                                : "analyst"
                            }
                            disabled={busyActionId === member.id}
                            onChange={(e) =>
                              onRoleChange(member, e.target.value as "admin" | "analyst" | "viewer")
                            }
                            className="h-8 px-2.5 rounded-lg border border-zinc-800 bg-[#09090b] text-xs text-zinc-200 outline-none focus:border-zinc-600 cursor-pointer"
                          >
                            <option value="admin">Admin</option>
                            <option value="analyst">Analyst</option>
                            <option value="viewer">Viewer</option>
                          </select>
                        ) : (
                          <span className="text-xs text-zinc-300">{formatRoleLabel(member.role)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-400">{member.department || "Analytics"}</td>
                      <td className="py-3 px-4 text-zinc-500 font-mono text-[11px] tabular-nums">
                        {member.joined_at || member.created_at
                          ? new Date(member.joined_at || member.created_at || "").toLocaleDateString()
                          : "—"}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {isOwner && !isPersonal && !isOwnerRow && !isSelf && (
                            <button
                              type="button"
                              onClick={() => onRequestTransfer(member)}
                              className="h-7 px-2.5 rounded-md border border-zinc-800 hover:bg-zinc-900 text-[11px] text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <ArrowRightLeft className="h-3 w-3" />
                              Make Owner
                            </button>
                          )}
                          {!isOwnerRow && (canManage || isSelf) ? (
                            <button
                              type="button"
                              onClick={() => onRequestRemove(member)}
                              className="h-7 px-2.5 rounded-md border border-zinc-800 hover:border-red-500/40 hover:bg-red-500/10 text-[11px] text-zinc-400 hover:text-red-300 inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              {isSelf ? "Leave" : "Remove"}
                            </button>
                          ) : (
                            !(isOwner && !isPersonal && !isOwnerRow && !isSelf) && (
                              <span className="text-[11px] text-zinc-600">—</span>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-zinc-300" />
          <h2 className="text-sm font-semibold text-zinc-100">Role Access Policy</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-zinc-800/60">
          {ROLE_OPTIONS.map((opt) => (
            <div key={opt.value} className="space-y-1 pt-2">
              <p className="text-xs font-semibold text-zinc-100">{opt.label}</p>
              <p className="text-xs text-zinc-400 leading-relaxed">{opt.summary}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
