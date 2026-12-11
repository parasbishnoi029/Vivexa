import { motion, AnimatePresence } from "motion/react";
import {
  Shield,
  Trash2,
  Key,
  Pencil,
  Building,
  Calendar,
  Lock,
  Unlock,
  Eye,
  ShieldCheck,
  CreditCard,
  ShieldQuestion,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { UserRecord } from "@/components/admin/AdminUserTypes";

interface AdminUsersTableProps {
  isLoading: boolean;
  search: string;
  paginatedUsers: UserRecord[];
  filteredCount: number;
  selectedUserIds: string[];
  setSelectedUserIds: (ids: string[]) => void;
  toggleUserSelection: (id: string) => void;
  selectAllVisible: (visible: UserRecord[]) => void;
  handleBulkRoleChange: (role: UserRecord["role"]) => void;
  handleBulkStatusChange: (status: UserRecord["status"]) => void;
  onViewProfile: (user: UserRecord) => void;
  onEditIdentity: (user: UserRecord) => void;
  onOpenRoleModal: (user: UserRecord) => void;
  onOpenPlanModal: (user: UserRecord) => void;
  onOpenPermissionsModal: (user: UserRecord) => void;
  onToggleStatus: (user: UserRecord) => void;
  onDeleteUser: (user: UserRecord) => void;
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  pageSize: number;
  setPageSize: (size: number) => void;
  totalPages: number;
}

export function AdminUsersTable({
  isLoading,
  search,
  paginatedUsers,
  filteredCount,
  selectedUserIds,
  setSelectedUserIds,
  toggleUserSelection,
  selectAllVisible,
  handleBulkRoleChange,
  handleBulkStatusChange,
  onViewProfile,
  onEditIdentity,
  onOpenRoleModal,
  onOpenPlanModal,
  onOpenPermissionsModal,
  onToggleStatus,
  onDeleteUser,
  page,
  setPage,
  pageSize,
  setPageSize,
  totalPages,
}: AdminUsersTableProps) {
  return (
    <>
      <AnimatePresence>
        {selectedUserIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-zinc-900 border-b border-zinc-700 px-6 py-3 flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold text-zinc-200">
                {selectedUserIds.length} users selected for administrative action
              </span>
              <div className="h-4 w-[1px] bg-zinc-800/80" />
              <Button size="sm" variant="ghost" onClick={() => setSelectedUserIds([])} className="text-[10px] text-zinc-400 hover:text-zinc-50 h-7">
                Deselect All
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => handleBulkRoleChange("Analyst")} className="bg-zinc-100 text-zinc-950 text-[10px] font-bold h-8 px-3 rounded-lg">
                Set Role: Analyst
              </Button>
              <Button size="sm" onClick={() => handleBulkStatusChange("suspended")} className="bg-rose-600 text-white text-[10px] font-bold h-8 px-3 rounded-lg">
                Suspend Accounts
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Card className="bg-[#111114] border-zinc-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#09090b]/50 border-b border-zinc-800">
              <tr className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                <th className="px-6 py-4 w-10">
                  <input
                    type="checkbox"
                    checked={selectedUserIds.length === paginatedUsers.length && paginatedUsers.length > 0}
                    onChange={() => selectAllVisible(paginatedUsers)}
                    className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-zinc-500/20"
                  />
                </th>
                <th className="px-6 py-4">Identity Context</th>
                <th className="px-6 py-4">Status &amp; Security</th>
                <th className="px-6 py-4">Administrative Role</th>
                <th className="px-6 py-4">Utilization</th>
                <th className="px-6 py-4">Compliance</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/40">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td colSpan={7} className="px-6 py-8">
                      <Skeleton className="h-10 w-full bg-zinc-800/40" />
                    </td>
                  </tr>
                ))
              ) : paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-zinc-500">
                    No identity matches found for context &quot;{search}&quot;.
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => (
                  <tr
                    key={user.id}
                    className={`hover:bg-zinc-800/30 transition-colors group ${selectedUserIds.includes(user.id) ? "bg-zinc-900" : ""}`}
                  >
                    <td className="px-6 py-4">
                      <input
                        type="checkbox"
                        checked={selectedUserIds.includes(user.id)}
                        onChange={() => toggleUserSelection(user.id)}
                        className="rounded border-zinc-700 bg-[#111114] accent-zinc-200 focus:ring-zinc-500/20"
                      />
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-10 w-10 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden shrink-0">
                          {user.avatar_url ? (
                            <img loading="lazy" src={user.avatar_url} alt={user.full_name || "User"} className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-xs font-bold text-zinc-200">
                              {(user.full_name || "User").split(" ").map((n) => n[0]).join("")}
                            </span>
                          )}
                        </div>
                        <div>
                          <div
                            className="font-bold text-sm text-zinc-50 group-hover:text-zinc-200 transition-colors cursor-pointer"
                            onClick={() => onViewProfile(user)}
                          >
                            {user.full_name}
                          </div>
                          <div className="text-[11px] text-zinc-500 flex items-center gap-2">
                            <span className="text-zinc-200/80">@{user.username}</span>
                            <span className="h-1 w-1 rounded-full bg-zinc-700" />
                            <span>{user.email}</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="space-y-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase border tracking-tighter ${
                            user.status === "active"
                              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                              : user.status === "suspended"
                              ? "bg-rose-500/10 text-rose-400 border-rose-500/20"
                              : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                          }`}
                        >
                          {user.status}
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          {user.two_factor_enabled ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <ShieldQuestion className="h-3.5 w-3.5 text-zinc-600" />
                          )}
                          <span className={`text-[10px] font-bold ${user.risk_score > 10 ? "text-rose-400" : "text-zinc-500"}`}>
                            Risk: {user.risk_score}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1">
                        <span className="text-[11px] font-bold text-zinc-50 flex items-center gap-1.5">
                          <Shield className="h-3.5 w-3.5 text-zinc-200" /> {user.role}
                        </span>
                        <span className="text-[10px] text-zinc-500 font-medium">
                          Plan: <span className="text-zinc-200">{user.plan}</span>
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-4">
                        <div className="text-center">
                          <span className="text-[11px] font-black text-zinc-50 block">{user.ai_requests}</span>
                          <span className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">AI Requests</span>
                        </div>
                        <div className="h-6 w-[1px] bg-zinc-800" />
                        <div className="text-center">
                          <span className="text-[11px] font-black text-zinc-50 block">
                            {user.storage_mb >= 1024
                              ? `${(user.storage_mb / 1024).toFixed(1)}GB`
                              : user.storage_mb > 0
                              ? `${user.storage_mb}MB`
                              : "0.0GB"}
                          </span>
                          <span className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">Storage</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-[10px] space-y-1">
                        <div className="flex items-center gap-1.5 text-zinc-400">
                          <Building className="h-3.5 w-3.5" /> {user.organization}
                        </div>
                        <div className="flex items-center gap-1.5 text-zinc-500 font-mono">
                          <Calendar className="h-3.5 w-3.5" /> Joined {new Date(user.created_at).toLocaleDateString()}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button size="sm" variant="ghost" title="View Full Profile Drawer" onClick={() => onViewProfile(user)} className="h-8 w-8 p-0 hover:bg-zinc-800/80 text-zinc-200">
                          <Eye className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Edit User Identity" onClick={() => onEditIdentity(user)} className="h-8 w-8 p-0 hover:bg-sky-500/20 text-sky-400">
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Change Role" onClick={() => onOpenRoleModal(user)} className="h-8 w-8 p-0 hover:bg-zinc-800/80 text-zinc-200">
                          <Shield className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Change Plan" onClick={() => onOpenPlanModal(user)} className="h-8 w-8 p-0 hover:bg-emerald-500/20 text-emerald-400">
                          <CreditCard className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" title="Manage Permissions" onClick={() => onOpenPermissionsModal(user)} className="h-8 w-8 p-0 hover:bg-amber-500/20 text-amber-300">
                          <Key className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={user.status === "active" ? "Suspend Account" : "Activate Account"}
                          onClick={() => onToggleStatus(user)}
                          className="h-8 w-8 p-0 hover:bg-amber-500/20 text-amber-400"
                        >
                          {user.status === "active" ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                        </Button>
                        <Button size="sm" variant="ghost" title="Delete User" onClick={() => onDeleteUser(user)} className="h-8 w-8 p-0 hover:bg-rose-500/20 text-rose-400">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-4 border-t border-zinc-800 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="text-xs text-zinc-500">
              Displaying <span className="text-zinc-50 font-bold">{paginatedUsers.length}</span> of{" "}
              <span className="text-zinc-50 font-bold">{filteredCount}</span> global identities
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-zinc-500">Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="bg-[#09090b] border border-zinc-800 text-xs text-zinc-50 rounded-lg px-2 h-8"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={1000}>All</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="bg-[#09090b] border-zinc-800 text-xs h-9 px-4"
            >
              Previous
            </Button>
            <div className="flex items-center gap-1 px-4">
              {Array.from({ length: Math.min(5, totalPages) }).map((_, i) => (
                <button
                  key={i}
                  onClick={() => setPage(i + 1)}
                  className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${
                    page === i + 1 ? "bg-zinc-100 text-zinc-950 shadow-lg" : "text-zinc-500 hover:text-zinc-50"
                  }`}
                >
                  {i + 1}
                </button>
              ))}
              {totalPages > 5 && <span className="text-zinc-600 px-1">...</span>}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={page === totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="bg-[#09090b] border-zinc-800 text-xs h-9 px-4"
            >
              Next Page
            </Button>
          </div>
        </div>
      </Card>
    </>
  );
}
