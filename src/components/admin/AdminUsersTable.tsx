import { useState } from "react";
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
  const [bulkRole, setBulkRole] = useState<UserRecord["role"]>("Analyst");

  const startPage = Math.max(1, Math.min(page - 2, totalPages - 4));
  const endPage = Math.min(totalPages, startPage + 4);
  const pageNumbers: number[] = [];
  for (let p = startPage; p <= endPage; p++) pageNumbers.push(p);

  return (
    <>
      <AnimatePresence>
        {selectedUserIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-zinc-900 border-b border-zinc-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium text-zinc-100 tabular-nums">
                {selectedUserIds.length} selected
              </span>
              <button
                type="button"
                onClick={() => setSelectedUserIds([])}
                className="text-zinc-400 hover:text-zinc-100 underline"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkRole}
                onChange={(e) => setBulkRole(e.target.value as UserRecord["role"])}
                className="h-7 rounded-md border border-zinc-700 bg-[#09090b] px-2 text-xs text-zinc-200"
              >
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Data Scientist">Data Scientist</option>
                <option value="Analyst">Analyst</option>
                <option value="Member">Member</option>
                <option value="Viewer">Viewer</option>
              </select>
              <Button
                size="sm"
                onClick={() => handleBulkRoleChange(bulkRole)}
                className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 text-xs font-medium h-7 px-2.5"
              >
                Apply Role
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleBulkStatusChange("active")}
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-xs h-7 px-2.5"
              >
                Activate
              </Button>
              <Button
                size="sm"
                onClick={() => handleBulkStatusChange("suspended")}
                className="bg-rose-600 text-white hover:bg-rose-500 text-xs h-7 px-2.5"
              >
                Suspend
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-[#09090b]/60 border-b border-zinc-800/80 text-[11px] font-medium text-zinc-500">
            <tr>
              <th className="px-4 py-2.5 w-10">
                <input
                  type="checkbox"
                  aria-label="Select all visible users"
                  checked={selectedUserIds.length === paginatedUsers.length && paginatedUsers.length > 0}
                  onChange={() => selectAllVisible(paginatedUsers)}
                  className="rounded border-zinc-700 bg-[#111114] accent-zinc-200"
                />
              </th>
              <th className="px-4 py-2.5">User</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Role &amp; Plan</th>
              <th className="px-4 py-2.5 text-right">Usage</th>
              <th className="px-4 py-2.5">Organization</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/50">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-4 py-3.5">
                    <Skeleton className="h-8 w-full bg-zinc-800/40" />
                  </td>
                </tr>
              ))
            ) : paginatedUsers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-zinc-500">
                  {search ? `No users matched "${search}".` : "No users match the selected filters."}
                </td>
              </tr>
            ) : (
              paginatedUsers.map((user) => {
                const statusColor =
                  user.status === "active"
                    ? "text-emerald-400"
                    : user.status === "suspended"
                    ? "text-rose-400"
                    : "text-amber-400";
                return (
                  <tr
                    key={user.id}
                    className={`hover:bg-zinc-900/60 transition-colors group ${
                      selectedUserIds.includes(user.id) ? "bg-zinc-900/80" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${user.email}`}
                        checked={selectedUserIds.includes(user.id)}
                        onChange={() => toggleUserSelection(user.id)}
                        className="rounded border-zinc-700 bg-[#111114] accent-zinc-200"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-8 w-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center overflow-hidden shrink-0">
                          {user.avatar_url ? (
                            <img
                              loading="lazy"
                              src={user.avatar_url}
                              alt={user.full_name || "User"}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="text-[11px] font-semibold text-zinc-200">
                              {(user.full_name || "U")
                                .split(" ")
                                .map((n) => n[0])
                                .slice(0, 2)
                                .join("")}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onViewProfile(user)}
                            className="font-medium text-zinc-100 hover:text-white transition-colors truncate block max-w-[200px] text-left"
                          >
                            {user.full_name}
                          </button>
                          <div className="text-[11px] text-zinc-500 truncate max-w-[220px]">{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className={`font-medium capitalize ${statusColor}`}>{user.status}</div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-zinc-500">
                        {user.two_factor_enabled ? (
                          <span className="inline-flex items-center gap-1 text-emerald-500">
                            <ShieldCheck className="h-3 w-3" /> MFA
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-zinc-500">
                            <ShieldQuestion className="h-3 w-3" /> No MFA
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-zinc-200">{user.role}</div>
                      <div className="text-[11px] text-zinc-500">{user.plan} plan</div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-mono tabular-nums">
                      <div className="text-zinc-200">{user.ai_requests} AI</div>
                      <div className="text-[11px] text-zinc-500">
                        {user.storage_mb >= 1024
                          ? `${(user.storage_mb / 1024).toFixed(1)} GB`
                          : `${user.storage_mb} MB`}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-zinc-300">
                        <Building className="h-3 w-3 text-zinc-500 shrink-0" />
                        <span className="truncate max-w-[140px]">{user.organization}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 font-mono tabular-nums mt-0.5">
                        <Calendar className="h-3 w-3 shrink-0" />
                        {new Date(user.created_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-0.5 opacity-80 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="View profile"
                          aria-label={`View ${user.email}`}
                          onClick={() => onViewProfile(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Edit identity"
                          aria-label={`Edit ${user.email}`}
                          onClick={() => onEditIdentity(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-sky-400"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Change role"
                          aria-label={`Change role for ${user.email}`}
                          onClick={() => onOpenRoleModal(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Change plan"
                          aria-label={`Change plan for ${user.email}`}
                          onClick={() => onOpenPlanModal(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-emerald-400"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Manage permissions"
                          aria-label={`Manage permissions for ${user.email}`}
                          onClick={() => onOpenPermissionsModal(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-amber-300"
                        >
                          <Key className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title={user.status === "active" ? "Suspend account" : "Activate account"}
                          aria-label={user.status === "active" ? `Suspend ${user.email}` : `Activate ${user.email}`}
                          onClick={() => onToggleStatus(user)}
                          className="h-7 w-7 p-0 hover:bg-zinc-800 text-zinc-400 hover:text-amber-400"
                        >
                          {user.status === "active" ? (
                            <Lock className="h-3.5 w-3.5" />
                          ) : (
                            <Unlock className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Remove user"
                          aria-label={`Remove ${user.email}`}
                          onClick={() => onDeleteUser(user)}
                          className="h-7 w-7 p-0 hover:bg-rose-500/15 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="px-4 py-3 border-t border-zinc-800/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3 text-zinc-400">
          <span className="tabular-nums">
            Showing <strong className="text-zinc-200 font-medium">{paginatedUsers.length}</strong> of{" "}
            <strong className="text-zinc-200 font-medium">{filteredCount}</strong>
          </span>
          <label className="flex items-center gap-1.5">
            <span>Rows</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="bg-[#09090b] border border-zinc-800 text-zinc-200 rounded-md px-1.5 h-7"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="bg-[#09090b] border-zinc-800 text-xs h-7 px-2.5"
          >
            Prev
          </Button>
          {pageNumbers.map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => setPage(num)}
              className={`h-7 min-w-[28px] px-1.5 rounded-md text-xs font-medium tabular-nums transition-colors ${
                page === num ? "bg-zinc-100 text-zinc-950" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              }`}
            >
              {num}
            </button>
          ))}
          <Button
            variant="outline"
            size="sm"
            disabled={page === totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="bg-[#09090b] border-zinc-800 text-xs h-7 px-2.5"
          >
            Next
          </Button>
        </div>
      </div>
    </>
  );
}
