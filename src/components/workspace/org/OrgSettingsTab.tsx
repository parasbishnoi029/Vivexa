import React from "react";
import { Settings, Check, Copy, Building2, User, AlertTriangle } from "lucide-react";
import type { OrganizationDetailPayload } from "@/lib/workspaceApi";
import { TEAM_INDUSTRIES, formatRoleLabel } from "./orgHelpers";

interface OrgSettingsTabProps {
  workspace?: { id: string; name: string; is_personal?: boolean };
  allWorkspaces: NonNullable<OrganizationDetailPayload["workspaces"]>;
  editOrgName: string;
  editOrgIndustry: string;
  canManage: boolean;
  isOwner: boolean;
  isPersonal: boolean;
  isSavingSettings: boolean;
  copiedId: string | null;
  onEditOrgNameChange: (val: string) => void;
  onEditOrgIndustryChange: (val: string) => void;
  onSaveSettings: (e: React.FormEvent) => void;
  onCopyId: (text: string, key: string) => void;
  onSwitchOrg: (wsId: string) => void;
  onRequestDeleteOrg: () => void;
}

export function OrgSettingsTab({
  workspace,
  allWorkspaces,
  editOrgName,
  editOrgIndustry,
  canManage,
  isOwner,
  isPersonal,
  isSavingSettings,
  copiedId,
  onEditOrgNameChange,
  onEditOrgIndustryChange,
  onSaveSettings,
  onCopyId,
  onSwitchOrg,
  onRequestDeleteOrg,
}: OrgSettingsTabProps) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={onSaveSettings} className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-zinc-300" />
            <h2 className="text-sm font-semibold text-zinc-100">Active Organization Profile</h2>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org-edit-name" className="block text-xs font-medium text-zinc-300">
              Organization Name
            </label>
            <input
              id="org-edit-name"
              type="text"
              value={editOrgName}
              onChange={(e) => onEditOrgNameChange(e.target.value)}
              disabled={!canManage || isSavingSettings}
              required
              minLength={2}
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="org-edit-industry" className="block text-xs font-medium text-zinc-300">
              Team Focus / Industry
            </label>
            <select
              id="org-edit-industry"
              value={editOrgIndustry}
              onChange={(e) => onEditOrgIndustryChange(e.target.value)}
              disabled={!canManage || isSavingSettings}
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500 disabled:opacity-60"
            >
              {TEAM_INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
              {!TEAM_INDUSTRIES.includes(editOrgIndustry) && editOrgIndustry && (
                <option value={editOrgIndustry}>{editOrgIndustry}</option>
              )}
            </select>
          </div>

          {workspace?.id && (
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-400">Organization ID</span>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-3 py-2 rounded-lg bg-[#09090b] border border-zinc-800 text-[11px] font-mono text-zinc-400 truncate">
                  {workspace.id}
                </code>
                <button
                  type="button"
                  onClick={() => onCopyId(workspace.id, "org_id")}
                  className="h-9 px-3 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-300 cursor-pointer"
                >
                  {copiedId === "org_id" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          )}

          {canManage ? (
            <button
              type="submit"
              disabled={isSavingSettings || editOrgName.trim().length < 2}
              className="h-9 px-4 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSavingSettings ? "Saving..." : "Save Organization Settings"}
            </button>
          ) : (
            <p className="text-[11px] text-zinc-500">
              Only organization Owners and Admins can modify organization settings.
            </p>
          )}
        </form>

        <div className="rounded-xl border border-zinc-800/80 bg-[#111114] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-zinc-100">Your Workspaces & Organizations</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-500 tabular-nums">{allWorkspaces.length}</span>
          </div>
          <div className="space-y-2">
            {allWorkspaces.map((ws) => {
              const isActive = ws.id === workspace?.id;
              return (
                <button
                  type="button"
                  key={ws.id}
                  onClick={() => onSwitchOrg(ws.id)}
                  className={`w-full p-3 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer ${
                    isActive
                      ? "border-zinc-600 bg-zinc-900/80"
                      : "border-zinc-800/80 bg-[#09090b] hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 shrink-0">
                      {ws.is_personal ? <User className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-zinc-100 truncate">{ws.name}</p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {ws.is_personal ? "Personal" : formatRoleLabel(ws.user_role)} · {ws.member_count || 1}{" "}
                        {(ws.member_count || 1) === 1 ? "member" : "members"}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-zinc-400 shrink-0">
                    {isActive ? "Active" : "Switch"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {isOwner && !isPersonal && workspace && (
        <div className="rounded-xl border border-red-500/25 bg-[#111114] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <h3 className="text-sm font-semibold">Delete Team Organization</h3>
            </div>
            <p className="text-xs text-zinc-400">
              Permanently remove <strong className="text-zinc-200">{workspace.name}</strong>, revoke all pending invitations, and disconnect all team seats. This action cannot be undone.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestDeleteOrg}
            className="h-9 px-4 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Delete Organization
          </button>
        </div>
      )}
    </div>
  );
}
