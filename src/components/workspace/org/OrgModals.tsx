import React from "react";
import { X, Check, Copy } from "lucide-react";
import type { OrganizationMemberRecord } from "@/lib/workspaceApi";
import { ROLE_OPTIONS, TEAM_INDUSTRIES, formatRoleLabel } from "./orgHelpers";

interface InviteModalProps {
  open: boolean;
  workspaceName?: string;
  inviteEmail: string;
  inviteRole: "admin" | "analyst" | "viewer";
  inviteDepartment: string;
  isSendingInvite: boolean;
  generatedInviteLink: string | null;
  copiedId: string | null;
  onClose: () => void;
  onEmailChange: (val: string) => void;
  onRoleChange: (val: "admin" | "analyst" | "viewer") => void;
  onDepartmentChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onResetForAnother: () => void;
  onCopyLink: (url: string, key: string) => void;
}

export function OrgInviteModal({
  open,
  workspaceName,
  inviteEmail,
  inviteRole,
  inviteDepartment,
  isSendingInvite,
  generatedInviteLink,
  copiedId,
  onClose,
  onEmailChange,
  onRoleChange,
  onDepartmentChange,
  onSubmit,
  onResetForAnother,
  onCopyLink,
}: InviteModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h2 className="text-sm font-semibold text-zinc-50">Invite to {workspaceName}</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Generate a secure, email-verified invite link with scoped permissions
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {generatedInviteLink ? (
          <div className="p-5 space-y-4">
            <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
              Invitation created for{" "}
              <strong className="text-emerald-100">{inviteEmail.trim().toLowerCase()}</strong> as{" "}
              <strong className="text-emerald-100">{formatRoleLabel(inviteRole)}</strong>. Share the link below:
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-400">Direct Invite Link</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={generatedInviteLink}
                  className="flex-1 h-9 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-xs font-mono text-zinc-300 outline-none"
                />
                <button
                  type="button"
                  onClick={() => onCopyLink(generatedInviteLink, "modal_invite")}
                  className="h-9 px-3 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedId === "modal_invite" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === "modal_invite" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onResetForAnother}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Invite Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="p-5 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="invite-email" className="block text-xs font-medium text-zinc-300">
                Teammate Email
              </label>
              <input
                id="invite-email"
                type="email"
                required
                placeholder="teammate@company.com"
                value={inviteEmail}
                onChange={(e) => onEmailChange(e.target.value)}
                disabled={isSendingInvite}
                autoFocus
                className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
              />
            </div>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-zinc-300">Access Role</span>
              <div className="space-y-2">
                {ROLE_OPTIONS.map((opt) => (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => onRoleChange(opt.value)}
                    className={`w-full p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      inviteRole === opt.value
                        ? "border-zinc-500 bg-zinc-900"
                        : "border-zinc-800 bg-[#09090b] hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-100">{opt.label}</span>
                      {inviteRole === opt.value && <Check className="h-3.5 w-3.5 text-zinc-100" />}
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{opt.summary}</p>
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="invite-dept" className="block text-xs font-medium text-zinc-300">
                Department (optional)
              </label>
              <input
                id="invite-dept"
                type="text"
                placeholder="e.g. Finance, Data Science, Executive"
                value={inviteDepartment}
                onChange={(e) => onDepartmentChange(e.target.value)}
                disabled={isSendingInvite}
                className="w-full h-9 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
              />
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSendingInvite || !inviteEmail.trim()}
                className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {isSendingInvite ? "Creating..." : "Create Invite Link"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface CreateOrgModalProps {
  open: boolean;
  newOrgName: string;
  newOrgIndustry: string;
  isCreatingOrg: boolean;
  onClose: () => void;
  onNameChange: (val: string) => void;
  onIndustryChange: (val: string) => void;
  onSubmit: (e: React.FormEvent) => void;
}

export function OrgCreateModal({
  open,
  newOrgName,
  newOrgIndustry,
  isCreatingOrg,
  onClose,
  onNameChange,
  onIndustryChange,
  onSubmit,
}: CreateOrgModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h2 className="text-sm font-semibold text-zinc-50">Create Team Organization</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Shared workspace for datasets, projects, notebooks, forecasts, and reports
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="create-org-name" className="block text-xs font-medium text-zinc-300">
              Organization Name
            </label>
            <input
              id="create-org-name"
              type="text"
              required
              minLength={2}
              placeholder="e.g. Acme Analytics, Finance FP&A"
              value={newOrgName}
              onChange={(e) => onNameChange(e.target.value)}
              autoFocus
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-500"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="create-org-industry" className="block text-xs font-medium text-zinc-300">
              Team Focus
            </label>
            <select
              id="create-org-industry"
              value={newOrgIndustry}
              onChange={(e) => onIndustryChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 outline-none focus:border-zinc-500"
            >
              {TEAM_INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCreatingOrg || newOrgName.trim().length < 2}
              className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
            >
              {isCreatingOrg ? "Creating..." : "Create Organization"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

interface ConfirmModalsProps {
  workspaceName?: string;
  currentUserId?: string;
  memberToRemove: OrganizationMemberRecord | null;
  isRemovingMember: boolean;
  onCancelRemove: () => void;
  onConfirmRemove: () => void;
  memberForTransfer: OrganizationMemberRecord | null;
  isTransferringOwner: boolean;
  onCancelTransfer: () => void;
  onConfirmTransfer: () => void;
  showDeleteOrgModal: boolean;
  deleteConfirmText: string;
  isDeletingOrg: boolean;
  onDeleteConfirmTextChange: (val: string) => void;
  onCancelDeleteOrg: () => void;
  onConfirmDeleteOrg: () => void;
}

export function OrgConfirmModals({
  workspaceName,
  currentUserId,
  memberToRemove,
  isRemovingMember,
  onCancelRemove,
  onConfirmRemove,
  memberForTransfer,
  isTransferringOwner,
  onCancelTransfer,
  onConfirmTransfer,
  showDeleteOrgModal,
  deleteConfirmText,
  isDeletingOrg,
  onDeleteConfirmTextChange,
  onCancelDeleteOrg,
  onConfirmDeleteOrg,
}: ConfirmModalsProps) {
  return (
    <>
      {memberToRemove && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-zinc-50">
                {memberToRemove.user_id === currentUserId ? "Leave organization?" : "Remove team member?"}
              </h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {memberToRemove.user_id === currentUserId
                  ? `You will lose access to shared datasets, projects, notebooks, and reports inside ${workspaceName}.`
                  : `${memberToRemove.full_name || memberToRemove.email} will immediately lose access to ${workspaceName}.`}
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onCancelRemove}
                disabled={isRemovingMember}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmRemove}
                disabled={isRemovingMember}
                className="flex-1 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
              >
                {isRemovingMember
                  ? "Removing..."
                  : memberToRemove.user_id === currentUserId
                    ? "Leave Organization"
                    : "Remove Member"}
              </button>
            </div>
          </div>
        </div>
      )}

      {memberForTransfer && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-zinc-50">Transfer organization ownership?</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                <strong className="text-zinc-200">{memberForTransfer.full_name || memberForTransfer.email}</strong> will become the new Owner of{" "}
                <strong className="text-zinc-200">{workspaceName}</strong>, and your role will change to Admin.
              </p>
            </div>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onCancelTransfer}
                disabled={isTransferringOwner}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmTransfer}
                disabled={isTransferringOwner}
                className="flex-1 h-9 rounded-lg bg-zinc-100 hover:bg-white text-xs font-semibold text-zinc-950 disabled:opacity-50 cursor-pointer"
              >
                {isTransferringOwner ? "Transferring..." : "Confirm Transfer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteOrgModal && workspaceName && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111114] border border-zinc-800 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-red-300">Delete {workspaceName}?</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                This permanently deletes the organization, revokes all pending invites, and disconnects member access. Type{" "}
                <strong className="text-zinc-100">{workspaceName}</strong> below to confirm.
              </p>
            </div>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => onDeleteConfirmTextChange(e.target.value)}
              placeholder={workspaceName}
              autoFocus
              className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-[#09090b] text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-red-500/50"
            />
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onCancelDeleteOrg}
                disabled={isDeletingOrg}
                className="flex-1 h-9 rounded-lg border border-zinc-800 text-xs font-medium text-zinc-300 hover:bg-zinc-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmDeleteOrg}
                disabled={isDeletingOrg || deleteConfirmText.trim() !== workspaceName}
                className="flex-1 h-9 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                {isDeletingOrg ? "Deleting..." : "Permanently Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
