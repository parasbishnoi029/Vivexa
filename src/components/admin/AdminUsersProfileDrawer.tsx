import { motion, AnimatePresence } from "motion/react";
import {
  X,
  Pencil,
  Lock,
  Building,
  Globe,
  MapPin,
  Zap,
  Box,
  Database,
  FileText,
  HardDrive,
  ShieldAlert,
  Flag,
  Fingerprint,
  CheckCircle2,
  History,
  ShieldCheck,
  Sparkles,
  Key,
  UserX,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { UserRecord } from "@/components/admin/AdminUserTypes";

interface AdminUsersProfileDrawerProps {
  isOpen: boolean;
  selectedUser: UserRecord | null;
  onClose: () => void;
  onEditIdentity: (user: UserRecord) => void;
  onResetPassword: (user: UserRecord) => void;
  onDeleteUser: (user: UserRecord) => void;
}

export function AdminUsersProfileDrawer({
  isOpen,
  selectedUser,
  onClose,
  onEditIdentity,
  onResetPassword,
  onDeleteUser,
}: AdminUsersProfileDrawerProps) {
  return (
    <AnimatePresence>
      {isOpen && selectedUser && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex justify-end"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#09090b]/80 backdrop-blur-sm"
          />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="relative w-full max-w-2xl bg-[#111114] border-l border-zinc-800 shadow-2xl h-full flex flex-col overflow-hidden"
          >
            <div className="p-8 bg-[#09090b] border-b border-zinc-800 relative">
              <button
                onClick={onClose}
                className="absolute top-6 right-6 h-10 w-10 flex items-center justify-center rounded-xl bg-[#111114] hover:bg-zinc-800 text-zinc-400 hover:text-zinc-50 transition-colors"
              >
                <X className="h-6 w-6" />
              </button>

              <div className="flex items-start gap-6">
                <div className="h-24 w-24 rounded-3xl bg-[#111114] border border-zinc-800 flex items-center justify-center relative shadow-inner">
                  {selectedUser.avatar_url ? (
                    <img
                      loading="lazy"
                      src={selectedUser.avatar_url}
                      alt={selectedUser.full_name || "User"}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl font-black text-zinc-200">
                      {(selectedUser.full_name || "User")
                        .split(" ")
                        .map((n) => n[0])
                        .join("")}
                    </span>
                  )}
                  <div
                    className={`absolute -bottom-1 -right-1 h-6 w-6 rounded-full border-4 border-slate-950 ${
                      selectedUser.status === "active" ? "bg-emerald-500" : "bg-rose-500"
                    }`}
                  />
                </div>
                <div className="space-y-2">
                  <h2 className="text-3xl font-black text-zinc-50 tracking-tight">{selectedUser.full_name}</h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-zinc-200 font-mono text-sm">@{selectedUser.username}</span>
                    <span className="h-1 w-1 rounded-full bg-zinc-700" />
                    <span className="text-zinc-400 text-sm">{selectedUser.email}</span>
                    <span className="px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[10px] font-black text-zinc-200 uppercase">
                      {selectedUser.plan} Plan
                    </span>
                  </div>
                  <div className="flex items-center gap-4 mt-4">
                    <Button
                      size="sm"
                      onClick={() => onEditIdentity(selectedUser)}
                      className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-[11px] font-bold h-9 px-6 rounded-xl"
                    >
                      <Pencil className="h-3.5 w-3.5 mr-2" /> Edit Full Identity
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onResetPassword(selectedUser)}
                      className="bg-[#111114] border-zinc-700 text-[11px] font-bold h-9 px-6 rounded-xl"
                    >
                      <Lock className="h-3.5 w-3.5 mr-2" /> Reset Access
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-8 space-y-8 scrollbar-hide">
              <div className="grid grid-cols-2 gap-8">
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                    <Building className="h-3.5 w-3.5" /> Corporate Placement
                  </h4>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Employee ID</span>
                      <span className="text-xs font-mono text-zinc-50">{selectedUser.employee_id}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Department</span>
                      <span className="text-xs font-bold text-zinc-50">{selectedUser.department}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Designation</span>
                      <span className="text-xs font-bold text-zinc-50">{selectedUser.designation}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Reporting Manager</span>
                      <span className="text-xs font-bold text-zinc-200 cursor-pointer hover:underline">
                        {selectedUser.manager}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                    <Globe className="h-3.5 w-3.5" /> Regional Context
                  </h4>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Country / Region</span>
                      <span className="text-xs font-bold text-zinc-50 flex items-center gap-2">
                        <MapPin className="h-3 w-3 text-rose-500" /> {selectedUser.country}
                      </span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Timezone</span>
                      <span className="text-xs font-bold text-zinc-50">{selectedUser.timezone}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Language Pref</span>
                      <span className="text-xs font-bold text-zinc-50">{selectedUser.language}</span>
                    </div>
                    <div className="flex justify-between items-center py-2 border-b border-zinc-800/60">
                      <span className="text-xs text-zinc-400">Phone Contact</span>
                      <span className="text-xs font-mono text-zinc-50">{selectedUser.phone}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                  <Zap className="h-3.5 w-3.5" /> Compute & Storage Utilization
                </h4>
                <div className="grid grid-cols-4 gap-4">
                  {[
                    { label: "Projects", value: selectedUser.projects_count, icon: Box, color: "text-sky-400" },
                    { label: "Datasets", value: selectedUser.datasets_count, icon: Database, color: "text-zinc-300" },
                    { label: "Reports", value: selectedUser.reports_count, icon: FileText, color: "text-emerald-400" },
                    {
                      label: "Storage",
                      value:
                        selectedUser.storage_mb >= 1024
                          ? `${(selectedUser.storage_mb / 1024).toFixed(1)}GB`
                          : selectedUser.storage_mb > 0
                          ? `${selectedUser.storage_mb}MB`
                          : "0.0GB",
                      icon: HardDrive,
                      color: "text-amber-400",
                    },
                  ].map((stat) => (
                    <div key={stat.label} className="bg-[#09090b] p-4 rounded-2xl border border-zinc-800 text-center">
                      <stat.icon className={`h-5 w-5 mx-auto mb-2 opacity-60 ${stat.color}`} />
                      <div className="text-lg font-black text-zinc-50">{stat.value}</div>
                      <div className="text-[9px] font-bold text-zinc-500 uppercase tracking-tighter">{stat.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-8">
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                    <ShieldAlert className="h-3.5 w-3.5" /> Security Posture
                  </h4>
                  <Card className="bg-[#09090b] border-zinc-800 p-4">
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs text-zinc-400">MFA Compliance</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[9px] font-bold ${
                          selectedUser.two_factor_enabled
                            ? "bg-emerald-500/10 text-emerald-400"
                            : "bg-rose-500/10 text-rose-400"
                        }`}
                      >
                        {selectedUser.two_factor_enabled ? "ENABLED" : "DISABLED"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between mb-4">
                      <span className="text-xs text-zinc-400">Security Risk Score</span>
                      <span
                        className={`text-xs font-black ${
                          selectedUser.risk_score > 15
                            ? "text-rose-400"
                            : selectedUser.risk_score > 8
                            ? "text-amber-400"
                            : "text-emerald-400"
                        }`}
                      >
                        {selectedUser.risk_score} / 100
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#111114] rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          selectedUser.risk_score > 15
                            ? "bg-rose-500"
                            : selectedUser.risk_score > 8
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                        style={{ width: `${selectedUser.risk_score}%` }}
                      />
                    </div>
                  </Card>
                </div>
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                    <Flag className="h-3.5 w-3.5" /> Feature Gates
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(selectedUser.feature_flags).map(([flag, enabled]) => (
                      <div
                        key={flag}
                        className="flex items-center justify-between bg-[#09090b] p-2 px-3 rounded-lg border border-zinc-800"
                      >
                        <span className="text-[10px] text-zinc-400 font-mono capitalize">{flag.replace("_", " ")}</span>
                        <div className={`h-2 w-2 rounded-full ${enabled ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800"}`} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest flex items-center gap-2">
                  <Fingerprint className="h-3.5 w-3.5 text-zinc-200" /> Granular Administrative Permissions
                </h4>
                <div className="bg-[#09090b] border border-zinc-800 rounded-2xl overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-[#111114] border-b border-zinc-800">
                      <tr className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">
                        <th className="px-4 py-3">Resource Domain</th>
                        <th className="px-4 py-3">Capability Level</th>
                        <th className="px-4 py-3 text-right">Integrity</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/40">
                      {Object.entries(selectedUser.permissions).map(([res, level]) => (
                        <tr key={res} className="hover:bg-[#111114]">
                          <td className="px-4 py-3 text-xs font-bold text-zinc-50 capitalize">{res}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-tighter border ${
                                level === "admin"
                                  ? "bg-zinc-900 text-zinc-200 border-zinc-700"
                                  : level === "edit"
                                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                  : level === "view"
                                  ? "bg-sky-500/10 text-sky-400 border-sky-500/20"
                                  : "bg-zinc-800 text-zinc-500 border-zinc-700"
                              }`}
                            >
                              {level}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 ml-auto" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-4">
                <h4 className="text-[11px] font-semibold text-zinc-400 flex items-center gap-2">
                  <History className="h-3.5 w-3.5" /> Account Lifecycle
                </h4>
                <div className="space-y-3 relative before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-zinc-800">
                  {[
                    {
                      event: "Last Sign-In / Activity",
                      context: selectedUser.status === "active" ? "Account active" : `Account ${selectedUser.status}`,
                      time: selectedUser.last_login ? new Date(selectedUser.last_login).toLocaleString() : "Unknown",
                      icon: ShieldCheck,
                      color: selectedUser.status === "active" ? "text-emerald-400" : "text-amber-400",
                    },
                    {
                      event: "Email Verification",
                      context: selectedUser.email,
                      time: selectedUser.email_verified ? "Verified" : "Unverified",
                      icon: Key,
                      color: selectedUser.email_verified ? "text-emerald-400" : "text-zinc-500",
                    },
                    {
                      event: "Account Created",
                      context: `Role: ${selectedUser.role} · Plan: ${selectedUser.plan}`,
                      time: selectedUser.created_at ? new Date(selectedUser.created_at).toLocaleString() : "Unknown",
                      icon: Sparkles,
                      color: "text-zinc-300",
                    },
                  ].map((act) => (
                    <div key={act.event} className="flex gap-3.5 relative">
                      <div
                        className={`h-6 w-6 rounded-full bg-[#111114] border border-zinc-800 flex items-center justify-center z-10 shrink-0 ${act.color}`}
                      >
                        <act.icon className="h-3 w-3" />
                      </div>
                      <div>
                        <div className="text-xs font-medium text-zinc-100">{act.event}</div>
                        <div className="text-[11px] text-zinc-500">
                          {act.context} · <span className="font-mono tabular-nums">{act.time}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-8 bg-[#09090b] border-t border-zinc-800 flex items-center justify-between">
              <Button
                variant="ghost"
                className="text-rose-500 hover:text-rose-400 hover:bg-rose-500/10 font-bold text-xs"
                onClick={() => {
                  onDeleteUser(selectedUser);
                  onClose();
                }}
              >
                <UserX className="h-4 w-4 mr-2" /> De-provision Account
              </Button>
              <div className="flex gap-3">
                <Button variant="outline" onClick={onClose} className="bg-[#111114] border-zinc-800 text-xs font-bold px-6">
                  Close
                </Button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
