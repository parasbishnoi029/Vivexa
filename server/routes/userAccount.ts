import express from "express";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { ServerStateStore } from "../services/ServerStateStore";
import { isUserAdmin } from "../utils/rbac";
import { SERVER_PLAN_LIMITS, resolveUserPlanTierAsync } from "../limits";

export const userAccountRouter = express.Router();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseKey || "placeholder",
  { auth: { persistSession: false, autoRefreshToken: false } }
);

const successResponse = (data: any, meta?: any) => ({
  success: true,
  data,
  meta: meta || null,
  error: null,
});

userAccountRouter.get("/settings", async (req, res) => {
  try {
    const user = (req as any).user;
    const [stored, override, billingSub] = await Promise.all([
      ServerStateStore.getUserSettingsAsync(user.id),
      ServerStateStore.getEffectiveUserOverrideAsync(user.id, user.email),
      ServerStateStore.getBillingSubscriptionAsync(user.id),
    ]);

    let dbProfile: any = null;
    let dbSettings: any = null;
    try {
      const [pByUserIdRes, pByIdRes, sRes] = await Promise.all([
        supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle(),
        supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
        supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
      ]);
      dbProfile = pByUserIdRes.data || pByIdRes.data || null;
      dbSettings = sRes.data || null;
    } catch {
      // fallback to server state store
    }

    const plan =
      override?.plan ||
      (billingSub?.status === "active" ? billingSub.plan : null) ||
      stored?.plan ||
      dbProfile?.plan ||
      user?.user_metadata?.plan ||
      "Free";

    const isAdmin = isUserAdmin(user);
    const resolvedRole =
      override?.role ||
      (isAdmin ? "Super Admin" : null) ||
      dbProfile?.role ||
      user?.user_metadata?.role ||
      "Member";

    if (override && user?.id && !String(user.id).startsWith("local-")) {
      const usersSync: Record<string, any> = {};
      const profilesSync: Record<string, any> = {};
      if (override.role) {
        const lower = override.role.toLowerCase();
        usersSync.role = lower.includes("super") ? "superadmin" : lower.includes("admin") ? "admin" : override.role;
        profilesSync.role = override.role;
      }
      if (override.plan) {
        usersSync.plan = override.plan.toLowerCase();
      }
      const syncTasks: Promise<any>[] = [];
      if (Object.keys(usersSync).length > 0) {
        syncTasks.push(Promise.resolve(supabase.from("users").update(usersSync).eq("id", user.id)));
      }
      if (Object.keys(profilesSync).length > 0) {
        syncTasks.push(Promise.resolve(supabase.from("profiles").update(profilesSync).eq("user_id", user.id)));
      }
      if (override.plan) {
        syncTasks.push(
          Promise.resolve(
            supabase
              .from("subscriptions")
              .upsert(
                {
                  user_id: user.id,
                  plan_id: override.plan.toLowerCase(),
                  status: "active",
                  updated_at: new Date().toISOString(),
                },
                { onConflict: "user_id" }
              )
          )
        );
      }
      if (syncTasks.length > 0) {
        Promise.all(syncTasks).catch(() => {});
      }
    }

    return res.json(
      successResponse({
        theme: stored?.theme || dbSettings?.theme || "dark",
        profile: {
          ...(dbProfile || {}),
          ...(stored?.profile || {}),
          ...(override?.full_name ? { full_name: override.full_name } : {}),
          ...(override?.department ? { department: override.department } : {}),
          ...(override?.designation ? { designation: override.designation } : {}),
          ...(override?.organization ? { company: override.organization } : {}),
          ...(override?.phone ? { phone: override.phone } : {}),
        },
        preferences: {
          ...(dbSettings?.preferences || {}),
          ...(stored?.preferences || {}),
        },
        plan,
        role: resolvedRole,
        isAdmin,
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

userAccountRouter.patch("/settings", async (req, res) => {
  try {
    const user = (req as any).user;
    const { theme, profile, preferences } = req.body || {};

    const patch: any = {};
    if (theme === "dark" || theme === "light" || theme === "system") {
      patch.theme = theme;
    }
    if (profile && typeof profile === "object") {
      const allowedProfileFields = [
        "full_name",
        "username",
        "company",
        "department",
        "designation",
        "phone",
        "location",
        "website",
        "portfolio",
        "bio",
        "avatar_url",
      ];
      const urlFields = new Set(["website", "portfolio", "avatar_url"]);
      const cleanProfile: Record<string, string> = {};
      for (const key of allowedProfileFields) {
        if (typeof profile[key] === "string") {
          const trimmed = profile[key].trim().slice(0, key === "bio" ? 1000 : 240);
          if (urlFields.has(key) && trimmed.length > 0) {
            try {
              const parsedUrl = new URL(trimmed);
              if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
                continue;
              }
            } catch {
              continue;
            }
          }
          cleanProfile[key] = trimmed;
        }
      }
      patch.profile = cleanProfile;
    }
    if (preferences && typeof preferences === "object") {
      patch.preferences = preferences;
    }

    const saved = ServerStateStore.upsertUserSettings(user.id, patch);

    try {
      if (patch.profile && Object.keys(patch.profile).length > 0) {
        await supabase.from("profiles").upsert({
          id: user.id,
          ...patch.profile,
          updated_at: new Date().toISOString(),
        });
      }
      if (patch.theme || patch.preferences) {
        await supabase.from("settings").upsert(
          {
            user_id: user.id,
            ...(patch.theme ? { theme: patch.theme } : {}),
            preferences: saved.preferences || {},
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id" }
        );
      }
    } catch {
      // ServerStateStore already persisted
    }

    return res.json(successResponse(saved));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

userAccountRouter.post("/upgrade-request", async (req, res) => {
  try {
    const user = (req as any).user;
    const requestedPlan = typeof req.body?.requested_plan === "string" ? req.body.requested_plan.trim() : "";
    const allowedPlans = ["Starter", "Pro", "Team", "Enterprise"];
    if (!allowedPlans.includes(requestedPlan)) {
      return res.status(400).json(
        successResponse(null, { error: "Please select a valid plan (Starter, Pro, Team, or Enterprise)." })
      );
    }

    const [override, storedSettings] = await Promise.all([
      ServerStateStore.getEffectiveUserOverrideAsync(user.id, user.email),
      ServerStateStore.getUserSettingsAsync(user.id),
    ]);
    const currentPlan = override?.plan || storedSettings?.plan || user?.user_metadata?.plan || "Free";

    const record = {
      id: `upg-${crypto.randomUUID()}`,
      user_id: user.id,
      user_email: user.email || "unknown@user",
      user_name:
        storedSettings?.profile?.full_name ||
        user?.user_metadata?.full_name ||
        user.email?.split("@")[0] ||
        "Workspace User",
      current_plan: currentPlan,
      requested_plan: requestedPlan,
      status: "pending" as const,
      date: new Date().toISOString(),
    };

    ServerStateStore.addUpgradeRequest(record);

    try {
      await supabase.from("upgrade_requests").insert({
        id: record.id,
        user_id: record.user_id,
        user_email: record.user_email,
        user_name: record.user_name,
        current_plan: record.current_plan,
        requested_plan: record.requested_plan,
        status: "pending",
        created_at: record.date,
      });
      await supabase.from("audit_logs").insert({
        user_id: user.id,
        action: "PLAN_UPGRADE_REQUESTED",
        resource_type: "BILLING",
        resource_id: record.id,
        payload: { current_plan: currentPlan, requested_plan: requestedPlan },
      });
    } catch {
      // Normalized store already persisted
    }

    return res.status(201).json(successResponse(record));
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});

userAccountRouter.get("/billing", async (req, res) => {
  try {
    const user = (req as any).user;
    const [override, stored, billingSub] = await Promise.all([
      ServerStateStore.getEffectiveUserOverrideAsync(user.id, user.email),
      ServerStateStore.getUserSettingsAsync(user.id),
      ServerStateStore.getBillingSubscriptionAsync(user.id),
    ]);
    const localRequests = ServerStateStore.getUpgradeRequestsForUser(user.id, user.email);

    let dbRequests: any[] = [];
    let dbInvoices: any[] = [];
    try {
      const [reqRes, invRes] = await Promise.all([
        supabase.from("upgrade_requests").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
        supabase.from("invoices").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
      ]);
      dbRequests = reqRes.data || [];
      dbInvoices = invRes.data || [];
    } catch {
      // Optional tables
    }

    const byId = new Map<string, any>();
    for (const r of dbRequests) byId.set(r.id, r);
    for (const r of localRequests) byId.set(r.id, r);
    const upgradeRequests = Array.from(byId.values()).sort(
      (a, b) => new Date(b.date || b.created_at || 0).getTime() - new Date(a.date || a.created_at || 0).getTime()
    );

    const tier = await resolveUserPlanTierAsync(user);
    const planName =
      override?.plan ||
      (billingSub?.status === "active" ? billingSub.plan : null) ||
      stored?.plan ||
      SERVER_PLAN_LIMITS[tier]?.name ||
      "Free";

    return res.json(
      successResponse({
        current_plan: planName,
        subscription: billingSub,
        upgrade_requests: upgradeRequests,
        invoices: dbInvoices,
      })
    );
  } catch (err: any) {
    return res.status(500).json(successResponse(null, { error: err.message }));
  }
});
