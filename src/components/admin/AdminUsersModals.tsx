import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { UserPlus2, X, Check, Pencil, Shield, CreditCard, Key } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { UserRecord } from "@/components/admin/AdminUserTypes";

interface AdminUsersModalsProps {
  selectedUser: UserRecord | null;
  showInviteModal: boolean;
  setShowInviteModal: (open: boolean) => void;
  inviteEmail: string;
  setInviteEmail: (v: string) => void;
  inviteName: string;
  setInviteName: (v: string) => void;
  inviteWorkspace: string;
  setInviteWorkspace: (v: string) => void;
  inviteRole: UserRecord["role"];
  setInviteRole: (v: UserRecord["role"]) => void;
  invitePlan: UserRecord["plan"];
  setInvitePlan: (v: UserRecord["plan"]) => void;
  invitePermissions: Record<string, boolean>;
  setInvitePermissions: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  isSubmittingInvite: boolean;
  handleSendInvite: (e: React.FormEvent) => void;

  showEditModal: boolean;
  setShowEditModal: (open: boolean) => void;
  editName: string;
  setEditName: (v: string) => void;
  editEmail: string;
  setEditEmail: (v: string) => void;
  editPhone: string;
  setEditPhone: (v: string) => void;
  editOrg: string;
  setEditOrg: (v: string) => void;
  editDept: string;
  setEditDept: (v: string) => void;
  editDesignation: string;
  setEditDesignation: (v: string) => void;
  editStatus: UserRecord["status"];
  setEditStatus: (v: UserRecord["status"]) => void;
  handleSaveIdentity: () => void;

  showRoleModal: boolean;
  setShowRoleModal: (open: boolean) => void;
  editingRole: UserRecord["role"];
  setEditingRole: (v: UserRecord["role"]) => void;
  handleUpdateRole: () => void;

  showPlanModal: boolean;
  setShowPlanModal: (open: boolean) => void;
  editingPlan: UserRecord["plan"];
  setEditingPlan: (v: UserRecord["plan"]) => void;
  handleUpdatePlan: () => void;

  showPermissionsModal: boolean;
  setShowPermissionsModal: (open: boolean) => void;
  editPermissions: Record<string, string>;
  setEditPermissions: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  handleSavePermissions: () => void;
}

export function AdminUsersModals(props: AdminUsersModalsProps) {
  const {
    selectedUser,
    showInviteModal,
    setShowInviteModal,
    inviteEmail,
    setInviteEmail,
    inviteName,
    setInviteName,
    inviteWorkspace,
    setInviteWorkspace,
    inviteRole,
    setInviteRole,
    invitePlan,
    setInvitePlan,
    invitePermissions,
    setInvitePermissions,
    isSubmittingInvite,
    handleSendInvite,
    showEditModal,
    setShowEditModal,
    editName,
    setEditName,
    editEmail,
    setEditEmail,
    editPhone,
    setEditPhone,
    editOrg,
    setEditOrg,
    editDept,
    setEditDept,
    editDesignation,
    setEditDesignation,
    editStatus,
    setEditStatus,
    handleSaveIdentity,
    showRoleModal,
    setShowRoleModal,
    editingRole,
    setEditingRole,
    handleUpdateRole,
    showPlanModal,
    setShowPlanModal,
    editingPlan,
    setEditingPlan,
    handleUpdatePlan,
    showPermissionsModal,
    setShowPermissionsModal,
    editPermissions,
    setEditPermissions,
    handleSavePermissions,
  } = props;

  return (
    <>
      <AnimatePresence>
        {showInviteModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#111114] border border-zinc-800 rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl"
            >
              <div className="p-8 border-b border-zinc-800 bg-[#09090b] flex items-center justify-between">
                <div>
                  <h3 className="text-2xl font-black text-zinc-50 tracking-tight flex items-center gap-3">
                    <UserPlus2 className="h-6 w-6 text-zinc-200" /> Invite Enterprise User
                  </h3>
                  <p className="text-sm text-zinc-500 mt-1 uppercase tracking-widest font-bold">
                    Vivexa Directory Service • New Identity Provisioning
                  </p>
                </div>
                <button
                  onClick={() => setShowInviteModal(false)}
                  className="text-zinc-400 hover:text-zinc-50 bg-[#111114] p-2 rounded-xl transition-all"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>

              <form onSubmit={handleSendInvite} className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">
                      Recipient Email Address
                    </label>
                    <Input
                      required
                      type="email"
                      placeholder="identity@enterprise.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      className="bg-[#09090b] border-zinc-800 h-12 rounded-xl focus:border-zinc-700"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">
                      Full Identity Name
                    </label>
                    <Input
                      placeholder="Jane Archer"
                      value={inviteName}
                      onChange={(e) => setInviteName(e.target.value)}
                      className="bg-[#09090b] border-zinc-800 h-12 rounded-xl focus:border-zinc-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">
                      Primary Workspace
                    </label>
                    <Input
                      value={inviteWorkspace}
                      onChange={(e) => setInviteWorkspace(e.target.value)}
                      className="bg-[#09090b] border-zinc-800 h-11 rounded-xl"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">
                      Administrative Role
                    </label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as any)}
                      className="w-full bg-[#09090b] border border-zinc-800 h-11 rounded-xl px-3 text-sm text-zinc-50"
                    >
                      <option value="Viewer">Viewer</option>
                      <option value="Analyst">Analyst</option>
                      <option value="Data Scientist">Data Scientist</option>
                      <option value="ML Engineer">ML Engineer</option>
                      <option value="Manager">Manager</option>
                      <option value="Admin">Admin</option>
                      <option value="Super Admin">Super Admin</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">
                      License Plan
                    </label>
                    <select
                      value={invitePlan}
                      onChange={(e) => setInvitePlan(e.target.value as any)}
                      className="w-full bg-[#09090b] border border-zinc-800 h-11 rounded-xl px-3 text-sm text-zinc-50"
                    >
                      <option value="Free">Free</option>
                      <option value="Pro">Pro</option>
                      <option value="Enterprise">Enterprise</option>
                      <option value="Custom">Custom</option>
                    </select>
                  </div>
                </div>

                <div className="p-4 bg-[#09090b] border border-zinc-800 rounded-2xl space-y-4">
                  <h4 className="text-[11px] font-black text-zinc-400 uppercase tracking-widest">
                    Granular Resource Permissions
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    {Object.entries(invitePermissions).map(([perm, enabled]) => (
                      <label key={perm} className="flex items-center gap-3 cursor-pointer group">
                        <div
                          className={`h-5 w-5 rounded border flex items-center justify-center transition-all ${
                            enabled ? "bg-zinc-100 text-zinc-950 border-zinc-700" : "bg-[#111114] border-zinc-700"
                          }`}
                        >
                          {enabled && <Check className="h-3 w-3 text-zinc-50" />}
                        </div>
                        <input
                          type="checkbox"
                          className="hidden"
                          checked={enabled}
                          onChange={(e) => setInvitePermissions((p) => ({ ...p, [perm]: e.target.checked }))}
                        />
                        <span className="text-xs text-zinc-400 group-hover:text-zinc-200 capitalize">
                          {perm.replace("_", " ")}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowInviteModal(false)}
                    className="text-zinc-500 hover:text-zinc-50 font-bold px-6"
                  >
                    Discard
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmittingInvite}
                    className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-black px-10 h-12 rounded-xl shadow-xl"
                  >
                    {isSubmittingInvite ? "Generating Token..." : "Dispatch Secure Invite"}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showEditModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#111114] border border-zinc-800 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-zinc-800 bg-[#09090b] flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-zinc-50 tracking-tight flex items-center gap-2">
                    <Pencil className="h-5 w-5 text-zinc-200" /> Edit Enterprise Identity
                  </h3>
                  <p className="text-xs text-zinc-500 mt-1 font-mono">User ID: {selectedUser.user_id}</p>
                </div>
                <button
                  onClick={() => setShowEditModal(false)}
                  className="text-zinc-400 hover:text-zinc-50 bg-[#111114] p-2 rounded-xl"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Full Name</label>
                    <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Email Address</label>
                    <Input value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Phone Number</label>
                    <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Organization</label>
                    <Input value={editOrg} onChange={(e) => setEditOrg(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Department</label>
                    <Input value={editDept} onChange={(e) => setEditDept(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Designation</label>
                    <Input value={editDesignation} onChange={(e) => setEditDesignation(e.target.value)} className="bg-[#09090b] border-zinc-800 h-10 rounded-xl" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Account Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as any)}
                    className="w-full bg-[#09090b] border border-zinc-800 h-10 rounded-xl px-3 text-sm text-zinc-50"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>

                <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
                  <Button variant="ghost" onClick={() => setShowEditModal(false)} className="text-zinc-500 hover:text-zinc-50 font-bold text-xs">
                    Cancel
                  </Button>
                  <Button onClick={handleSaveIdentity} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-black text-xs px-6 h-10 rounded-xl">
                    Save Changes
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showRoleModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#111114] border border-zinc-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-zinc-800 bg-[#09090b] flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-zinc-50 tracking-tight flex items-center gap-2">
                    <Shield className="h-5 w-5 text-zinc-200" /> Change User Role
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    {selectedUser.full_name} ({selectedUser.email})
                  </p>
                </div>
                <button
                  onClick={() => setShowRoleModal(false)}
                  className="text-zinc-400 hover:text-zinc-50 bg-[#111114] p-2 rounded-xl"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Select Role</label>
                  <select
                    value={editingRole}
                    onChange={(e) => setEditingRole(e.target.value as any)}
                    className="w-full bg-[#09090b] border border-zinc-800 h-11 rounded-xl px-3 text-sm text-zinc-50"
                  >
                    <option value="Guest">Guest</option>
                    <option value="Viewer">Viewer</option>
                    <option value="Member">Member</option>
                    <option value="Analyst">Analyst</option>
                    <option value="Data Scientist">Data Scientist</option>
                    <option value="ML Engineer">ML Engineer</option>
                    <option value="Manager">Manager</option>
                    <option value="Finance">Finance</option>
                    <option value="Developer">Developer</option>
                    <option value="Support Engineer">Support Engineer</option>
                    <option value="Admin">Admin</option>
                    <option value="Super Admin">Super Admin</option>
                  </select>
                </div>

                <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
                  <Button variant="ghost" onClick={() => setShowRoleModal(false)} className="text-zinc-500 hover:text-zinc-50 font-bold text-xs">
                    Cancel
                  </Button>
                  <Button onClick={handleUpdateRole} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-black text-xs px-6 h-10 rounded-xl">
                    Update Role
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPlanModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#111114] border border-zinc-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-zinc-800 bg-[#09090b] flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-zinc-50 tracking-tight flex items-center gap-2">
                    <CreditCard className="h-5 w-5 text-emerald-400" /> Change Subscription Plan
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    {selectedUser.full_name} ({selectedUser.email})
                  </p>
                </div>
                <button
                  onClick={() => setShowPlanModal(false)}
                  className="text-zinc-400 hover:text-zinc-50 bg-[#111114] p-2 rounded-xl"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-500 uppercase tracking-widest block">Select Plan</label>
                  <select
                    value={editingPlan}
                    onChange={(e) => setEditingPlan(e.target.value as any)}
                    className="w-full bg-[#09090b] border border-zinc-800 h-11 rounded-xl px-3 text-sm text-zinc-50"
                  >
                    <option value="Free">Free</option>
                    <option value="Student">Student</option>
                    <option value="Pro">Pro</option>
                    <option value="Enterprise">Enterprise</option>
                    <option value="Custom">Custom</option>
                  </select>
                </div>

                <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
                  <Button variant="ghost" onClick={() => setShowPlanModal(false)} className="text-zinc-500 hover:text-zinc-50 font-bold text-xs">
                    Cancel
                  </Button>
                  <Button onClick={handleUpdatePlan} className="bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs px-6 h-10 rounded-xl">
                    Update Plan
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPermissionsModal && selectedUser && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[#111114] border border-zinc-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl"
            >
              <div className="p-6 border-b border-zinc-800 bg-[#09090b] flex items-center justify-between">
                <div>
                  <h3 className="text-xl font-black text-zinc-50 tracking-tight flex items-center gap-2">
                    <Key className="h-5 w-5 text-amber-400" /> Granular Administrative Permissions
                  </h3>
                  <p className="text-xs text-zinc-400 mt-1">{selectedUser.full_name}</p>
                </div>
                <button
                  onClick={() => setShowPermissionsModal(false)}
                  className="text-zinc-400 hover:text-zinc-50 bg-[#111114] p-2 rounded-xl"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {Object.entries(editPermissions).map(([domain, level]) => (
                  <div key={domain} className="flex items-center justify-between bg-[#09090b] p-3 rounded-xl border border-zinc-800">
                    <span className="text-xs font-bold text-zinc-50 capitalize">{domain}</span>
                    <select
                      value={level}
                      onChange={(e) => setEditPermissions((p) => ({ ...p, [domain]: e.target.value }))}
                      className="bg-[#111114] border border-zinc-700 h-8 rounded-lg px-2 text-xs text-zinc-50"
                    >
                      <option value="none">None</option>
                      <option value="view">View</option>
                      <option value="create">Create</option>
                      <option value="edit">Edit</option>
                      <option value="delete">Delete</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                ))}

                <div className="pt-4 border-t border-zinc-800 flex justify-end gap-3">
                  <Button variant="ghost" onClick={() => setShowPermissionsModal(false)} className="text-zinc-500 hover:text-zinc-50 font-bold text-xs">
                    Cancel
                  </Button>
                  <Button onClick={handleSavePermissions} className="bg-amber-600 hover:bg-amber-500 text-white font-black text-xs px-6 h-10 rounded-xl">
                    Save Permissions
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
