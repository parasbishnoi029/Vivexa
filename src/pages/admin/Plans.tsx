import { useState, useEffect, useCallback, useMemo } from "react";
import { CheckCircle2, Loader2, ArrowRight, Check, X, RefreshCw, Search, AlertCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { useAuthStore } from "@/stores/authStore";
import { clientLogger } from "@/lib/clientLogger";

type UpgradeRequest = {
  id: string;
  user_id?: string;
  user_email: string;
  user_name: string;
  current_plan: string;
  requested_plan: string;
  status: "pending" | "approved" | "rejected";
  date: string;
};

type StatusFilter = "pending" | "approved" | "rejected" | "all";

const DEFAULT_PLANS = [
  {
    id: "plan-starter",
    name: "Starter",
    audience: "For individual exploration",
    price_label: "$0 / mo",
    features: [
      "Up to 5 datasets (max 100 MB each)",
      "Standard SQL & Python execution",
      "Community support & core analytics",
      "1 workspace seat",
    ],
  },
  {
    id: "plan-pro",
    name: "Pro",
    audience: "For growing analytics teams",
    price_label: "$49 / mo",
    features: [
      "Up to 50 datasets (max 2 GB each)",
      "Polars vectorized memory engine",
      "AI Analyst & executive reports",
      "5 workspace collaboration seats",
      "Priority email support",
    ],
  },
  {
    id: "plan-enterprise",
    name: "Enterprise",
    audience: "For scaled organizations",
    price_label: "$499 / mo",
    features: [
      "Unlimited datasets & Parquet storage",
      "Full semantic metric dictionary & RLS",
      "Unlimited seats & SSO integration",
      "Dedicated support & SLA",
    ],
  },
  {
    id: "plan-custom",
    name: "Custom / VPC",
    audience: "For regulated deployments",
    price_label: "Custom",
    features: [
      "VPC or on-premise deployment",
      "SIEM audit trail export",
      "Dedicated infrastructure engineer",
      "Custom security & compliance terms",
    ],
  },
];

export default function AdminPlans() {
  const { session } = useAuthStore();
  const token = session?.access_token;
  const [plans, setPlans] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [requests, setRequests] = useState<UpgradeRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [search, setSearch] = useState("");
  const [isProcessingId, setIsProcessingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const { data: dbPlans, error: plansErr } = await supabase.from("plans").select("*");
      if (!plansErr && dbPlans && dbPlans.length > 0) {
        setPlans(dbPlans);
      } else {
        setPlans(DEFAULT_PLANS);
      }

      if (token) {
        const res = await fetch("/api/v1/admin/upgrade-requests", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          setErrorMsg("Unable to load upgrade requests from the server.");
          return;
        }
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setRequests(json.data);
        }
      }
    } catch (err: any) {
      clientLogger.warn("admin_plans_load_failed", { error: err instanceof Error ? err.message : String(err) });
      setPlans(DEFAULT_PLANS);
      setErrorMsg(err?.message || "Failed to load subscription data.");
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAction = async (reqItem: UpgradeRequest, action: "approved" | "rejected") => {
    if (!token) {
      toast.error("Active admin session required.");
      return;
    }
    setIsProcessingId(reqItem.id);
    const toastId = toast.loading(`${action === "approved" ? "Approving" : "Rejecting"} ${reqItem.user_email}...`);

    try {
      const res = await fetch(`/api/v1/admin/upgrade-requests/${reqItem.id}/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          requested_plan: reqItem.requested_plan,
          user_email: reqItem.user_email,
          user_id: reqItem.user_id,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) {
        toast.error(json?.meta?.error || json?.error || "Failed to process upgrade request.", { id: toastId });
        return;
      }

      setRequests((prev) => prev.map((req) => (req.id === reqItem.id ? { ...req, status: action } : req)));
      toast.success(
        `Request for ${reqItem.user_email} ${action === "approved" ? "approved" : "rejected"}.`,
        { id: toastId }
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to process request.", { id: toastId });
    } finally {
      setIsProcessingId(null);
    }
  };

  const counts = useMemo(
    () => ({
      pending: requests.filter((r) => r.status === "pending").length,
      approved: requests.filter((r) => r.status === "approved").length,
      rejected: requests.filter((r) => r.status === "rejected").length,
      all: requests.length,
    }),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      const matchesStatus = statusFilter === "all" || r.status === statusFilter;
      const matchesQuery =
        !q ||
        r.user_email?.toLowerCase().includes(q) ||
        r.user_name?.toLowerCase().includes(q) ||
        r.requested_plan?.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [requests, statusFilter, search]);

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">Plans &amp; Upgrade Requests</h1>
          <p className="text-xs text-zinc-400 mt-1">
            Review plan change requests and reference tier allocations.
          </p>
        </div>
        <Button
          onClick={loadData}
          disabled={isLoading}
          variant="outline"
          size="sm"
          className="h-8 bg-[#111114] border-zinc-800 text-zinc-300 hover:text-zinc-50 text-xs whitespace-nowrap w-fit"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-800/50 bg-rose-950/30 px-4 py-3 text-xs text-rose-300">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {errorMsg}
          </span>
          <Button variant="ghost" size="sm" onClick={loadData} className="h-7 text-xs text-rose-200">
            Retry
          </Button>
        </div>
      )}

      {/* Upgrade Requests Queue & History */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#111114] overflow-hidden">
        <div className="p-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(["pending", "approved", "rejected", "all"] as StatusFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? "bg-zinc-800 text-zinc-50"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                {key}{" "}
                <span className="font-mono tabular-nums text-[11px] text-zinc-500 ml-1">{counts[key]}</span>
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-60">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Search user or plan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#09090b] border border-zinc-800 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-700"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="p-4 space-y-2.5">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full bg-zinc-800/40" />
            ))}
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            {statusFilter === "pending"
              ? "No pending upgrade requests."
              : "No upgrade requests match this filter."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[#09090b]/60 border-b border-zinc-800/80 text-[11px] font-medium text-zinc-500">
                <tr>
                  <th className="px-5 py-2.5">User</th>
                  <th className="px-5 py-2.5">Tier Change</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5">Requested</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-zinc-900/50 transition-colors">
                    <td className="px-5 py-3">
                      <div className="font-medium text-zinc-100">{req.user_name || "User"}</div>
                      <div className="text-[11px] font-mono text-zinc-500">{req.user_email}</div>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span className="text-zinc-400">{req.current_plan}</span>
                      <ArrowRight className="inline h-3 w-3 mx-1.5 text-zinc-600" />
                      <span className="font-medium text-zinc-100">{req.requested_plan}</span>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={`font-medium capitalize ${
                          req.status === "approved"
                            ? "text-emerald-400"
                            : req.status === "rejected"
                            ? "text-rose-400"
                            : "text-amber-400"
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono tabular-nums text-[11px] text-zinc-500 whitespace-nowrap">
                      {req.date ? new Date(req.date).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {req.status === "pending" ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            disabled={isProcessingId === req.id}
                            onClick={() => handleAction(req, "rejected")}
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 bg-[#09090b] border-zinc-800 hover:bg-rose-500/15 hover:text-rose-300 hover:border-rose-500/30 text-xs"
                          >
                            <X className="h-3.5 w-3.5 mr-1" /> Reject
                          </Button>
                          <Button
                            disabled={isProcessingId === req.id}
                            onClick={() => handleAction(req, "approved")}
                            size="sm"
                            className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                          >
                            {isProcessingId === req.id ? (
                              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5 mr-1" />
                            )}
                            Approve
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-600">Processed</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Subscription Tier Matrix */}
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Subscription Tiers</h2>
          <p className="text-xs text-zinc-500">Reference plan limits and pricing structure.</p>
        </div>
        <div className="grid gap-px rounded-xl border border-zinc-800/80 bg-zinc-800/80 overflow-hidden md:grid-cols-2 lg:grid-cols-4">
          {plans.map((plan) => {
            const featuresList = Array.isArray(plan.features) ? plan.features : [];
            const priceLabel =
              plan.price_label ||
              (typeof plan.price_usd === "string"
                ? plan.price_usd
                : typeof plan.price_usd === "number"
                ? `$${plan.price_usd} / mo`
                : "Custom");
            return (
              <div key={plan.id} className="bg-[#111114] p-5 flex flex-col">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-zinc-50">{plan.name}</h3>
                </div>
                {plan.audience && <p className="text-[11px] text-zinc-500 mt-0.5">{plan.audience}</p>}
                <div className="mt-3 text-xl font-semibold font-mono tabular-nums text-zinc-100">
                  {priceLabel}
                </div>
                <ul className="mt-4 space-y-2 border-t border-zinc-800/80 pt-4 flex-1">
                  {featuresList.map((feature: string, j: number) => (
                    <li key={j} className="flex items-start gap-2 text-xs text-zinc-300">
                      <CheckCircle2 className="h-3.5 w-3.5 text-zinc-500 shrink-0 mt-0.5" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
