import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { User, Settings, CreditCard, HelpCircle, LogOut, ChevronDown, Activity, HardDrive, FolderKanban, Sun, Moon, Laptop } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useAuthStore } from "@/stores/authStore";
import { useTheme } from "@/providers/ThemeProvider";
import { supabase } from "@/lib/supabase";

export function ProfileDropdown() {
  const [isOpen, setIsOpen] = useState(false);
  const { user, session, signOut } = useAuthStore();
  const { theme, setTheme, systemTheme } = useTheme();
  
  const [profileData, setProfileData] = useState<{
    full_name: string;
    avatar_url: string;
    role: string;
    plan: string;
  }>({
    full_name: user?.user_metadata?.first_name ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ''}` : (user?.email?.split('@')[0] || 'User'),
    avatar_url: user?.user_metadata?.avatar_url || '',
    role: user?.app_metadata?.role || user?.user_metadata?.role || 'Member',
    plan: user?.app_metadata?.plan || user?.user_metadata?.plan || 'Free'
  });

  const [metrics, setMetrics] = useState({
    projects: 0,
    datasets: 0,
    storage: 0,
    plan: user?.app_metadata?.plan || user?.user_metadata?.plan || 'Free',
    role: user?.app_metadata?.role || user?.user_metadata?.role || 'Member'
  });

  useEffect(() => {
    if (user) {
      let cancelled = false;
      async function loadProfile() {
        try {
          // 1. Fetch authoritative role, plan, and profile overrides from backend RBAC API
          let serverRole: string | null = null;
          let serverPlan: string | null = null;
          let serverProfile: Record<string, any> | null = null;

          let accessToken = session?.access_token;
          if (!accessToken) {
            try {
              const { data } = await supabase.auth.getSession();
              accessToken = data?.session?.access_token;
            } catch {
              // ignore session lookup failure
            }
          }

          if (accessToken) {
            try {
              const settingsRes = await fetch('/api/v1/user/settings', {
                headers: { Authorization: `Bearer ${accessToken}` },
              });
              if (settingsRes.ok) {
                const settingsJson = await settingsRes.json();
                if (settingsJson?.success && settingsJson?.data) {
                  serverRole =
                    settingsJson.data.role ||
                    (settingsJson.data.isAdmin ? 'Super Admin' : null);
                  serverPlan = settingsJson.data.plan || null;
                  serverProfile = settingsJson.data.profile || null;
                }
              }
            } catch {
              // fall back to Supabase metadata if server is unreachable
            }
          }

          // 2. Fetch workspace usage metrics and fallback profile fields from Supabase
          const [profileRes, uDataRes, pCountRes, dCountRes, sDataRes] = await Promise.all([
            supabase.from('profiles').select('*').eq('user_id', user?.id).maybeSingle(),
            supabase.from('users').select('*').eq('id', user?.id).maybeSingle(),
            supabase.from('projects').select('*', { count: 'exact', head: true }).eq('owner_id', user?.id),
            supabase.from('datasets').select('*', { count: 'exact', head: true }).eq('user_id', user?.id),
            supabase.from('datasets').select('size_bytes').eq('user_id', user?.id),
          ]);

          if (cancelled) return;

          const profile = profileRes.data;
          const uData = uDataRes.data;
          const pCount = pCountRes.count;
          const dCount = dCountRes.count;
          const sData = sDataRes.data;

          const storage = sData?.reduce((acc, curr) => acc + (curr.size_bytes || 0), 0) || 0;

          const fullName =
            serverProfile?.full_name ||
            profile?.full_name ||
            uData?.full_name ||
            (user?.user_metadata?.first_name ? `${user.user_metadata.first_name} ${user.user_metadata.last_name || ''}`.trim() : '') ||
            user?.email?.split('@')[0] ||
            'User';
          const avatarUrl =
            serverProfile?.avatar_url ||
            profile?.avatar_url ||
            uData?.avatar_url ||
            user?.user_metadata?.avatar_url ||
            '';
          const role =
            serverRole ||
            user?.app_metadata?.role ||
            profile?.role ||
            uData?.role ||
            user?.user_metadata?.role ||
            'Member';
          const plan =
            serverPlan ||
            user?.app_metadata?.plan ||
            uData?.plan ||
            profile?.plan ||
            user?.user_metadata?.plan ||
            'Free';

          setProfileData({
            full_name: fullName,
            avatar_url: avatarUrl,
            role,
            plan
          });

          setMetrics({
            projects: pCount || 0,
            datasets: dCount || 0,
            storage: storage / (1024 * 1024), // MB
            plan,
            role
          });
        } catch (err) {
          console.warn("Error loading profile dropdown data:", err);
        }
      }
      loadProfile();

      const handleProfileUpdated = () => {
        loadProfile();
      };
      window.addEventListener('vivexa:user_profile_updated', handleProfileUpdated);
      return () => {
        cancelled = true;
        window.removeEventListener('vivexa:user_profile_updated', handleProfileUpdated);
      };
    }
  }, [user, session?.access_token]);

  const initials = profileData.full_name 
    ? profileData.full_name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() 
    : (user?.email?.substring(0, 2).toUpperCase() || 'U');

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1.5 rounded-lg p-1 hover:bg-zinc-900 transition-colors cursor-pointer"
        aria-label="Open account menu"
      >
        <div className="h-7 w-7 rounded-md bg-zinc-800 border border-zinc-700 flex items-center justify-center font-medium text-xs text-zinc-100 overflow-hidden">
          {profileData.avatar_url ? (
            <img loading="lazy" src={profileData.avatar_url} alt={profileData.full_name} className="h-full w-full object-cover" />
          ) : (
            <span>{initials}</span>
          )}
        </div>
        <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.14 }}
              className="absolute right-0 top-full mt-2 w-68 rounded-xl border border-zinc-800 bg-[#111114] shadow-xl z-50 overflow-hidden"
            >
              <div className="p-4 border-b border-zinc-800/80">
                <div className="flex items-center gap-3 mb-3">
                  <div className="h-9 w-9 shrink-0 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center font-semibold text-xs text-zinc-100 overflow-hidden">
                    {profileData.avatar_url ? (
                      <img loading="lazy" src={profileData.avatar_url} alt={profileData.full_name} className="h-full w-full object-cover" />
                    ) : (
                      initials
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-100 truncate">{profileData.full_name}</p>
                    <p className="text-xs text-zinc-500 truncate">{user?.email}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-500 mb-1">
                  <span>Role <span className="text-zinc-300 capitalize">{metrics.role}</span></span>
                  <span>Plan <span className="text-zinc-200 capitalize">{metrics.plan}</span></span>
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-500 font-mono tabular-nums">
                  <span className="flex items-center gap-1"><FolderKanban className="h-3 w-3" /> {metrics.projects} projects</span>
                  <span className="flex items-center gap-1"><HardDrive className="h-3 w-3" /> {metrics.storage.toFixed(1)} MB</span>
                </div>
              </div>

              <div className="p-1.5 space-y-0.5">
                <Link to="/workspace/settings" onClick={() => setIsOpen(false)} className="flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 rounded-lg transition-colors">
                  <User className="h-4 w-4 text-zinc-500" /> Profile
                </Link>
                <Link to="/workspace/settings" onClick={() => setIsOpen(false)} className="flex items-center gap-2.5 px-3 py-2 text-sm text-zinc-300 hover:text-zinc-50 hover:bg-zinc-900 rounded-lg transition-colors">
                  <Settings className="h-4 w-4 text-zinc-500" /> Settings
                </Link>

                <div className="pt-2 pb-1 px-2.5">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-1.5">
                    <span>Appearance</span>
                    <span className="font-mono capitalize text-zinc-400">
                      {theme === 'system' ? `Auto (${systemTheme})` : theme}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#09090b] rounded-lg border border-zinc-800">
                    <button
                      type="button"
                      title="Auto-sync with OS"
                      onClick={() => setTheme("system")}
                      className={`flex items-center justify-center gap-1 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        theme === "system"
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <Laptop className="h-3 w-3" />
                      <span>Auto</span>
                    </button>
                    <button
                      type="button"
                      title="Dark Mode"
                      onClick={() => setTheme("dark")}
                      className={`flex items-center justify-center gap-1 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        theme === "dark"
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <Moon className="h-3 w-3" />
                      <span>Dark</span>
                    </button>
                    <button
                      type="button"
                      title="Light Mode"
                      onClick={() => setTheme("light")}
                      className={`flex items-center justify-center gap-1 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        theme === "light"
                          ? "bg-zinc-800 text-zinc-50"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      <Sun className="h-3 w-3" />
                      <span>Light</span>
                    </button>
                  </div>
                </div>

                <div className="h-px bg-zinc-800/80 my-1.5 mx-2" />
                <button
                  type="button"
                  onClick={async () => {
                    setIsOpen(false);
                    await signOut();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                >
                  <LogOut className="h-4 w-4" /> Sign out
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
