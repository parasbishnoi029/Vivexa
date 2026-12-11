import React from "react";
import {
  User,
  Shield,
  Globe,
  Building,
  Users,
  Zap,
  Download,
  CheckCircle2,
  AlertTriangle,
  LayoutDashboard,
  Clock,
  Camera,
  Loader2,
  Key,
  Laptop,
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

interface ProfileAndWorkspaceTabsProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  navigate: (to: string) => void;
  user: any;
  initials: string;
  userPlan: string;
  storageBytes: number;
  apiKeysCount: number;
  auditLogs: any[];
  handleBackupWorkspace: () => void;

  fullName: string;
  setFullName: (v: string) => void;
  username: string;
  setUsername: (v: string) => void;
  company: string;
  setCompany: (v: string) => void;
  department: string;
  setDepartment: (v: string) => void;
  role: string;
  setRole: (v: string) => void;
  designation: string;
  setDesignation: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  location: string;
  setLocation: (v: string) => void;
  website: string;
  setWebsite: (v: string) => void;
  portfolio: string;
  setPortfolio: (v: string) => void;
  bio: string;
  setBio: (v: string) => void;
  avatarUrl: string;
  isSaving: boolean;
  isUploadingAvatar: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  handleAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleSaveProfile: () => void;
  profileCompletion: number;

  theme: string;
  setTheme: (theme: any) => void;
  resolvedTheme: string;
  systemTheme: string;
  hasManualOverride: boolean;
  resetToSystem: () => void;
  saveSetting: (key: string, value: any) => void;

  displayLanguage: string;
  setDisplayLanguage: (v: string) => void;
  displayTimezone: string;
  setDisplayTimezone: (v: string) => void;

  workspaceName: string;
  setWorkspaceName: (v: string) => void;
  workspaceRegion: string;
  setWorkspaceRegion: (v: string) => void;
}

export function ProfileAndWorkspaceTabs(props: ProfileAndWorkspaceTabsProps) {
  const {
    activeTab,
    setActiveTab,
    navigate,
    user,
    initials,
    userPlan,
    storageBytes,
    apiKeysCount,
    auditLogs,
    handleBackupWorkspace,
    fullName,
    setFullName,
    username,
    setUsername,
    company,
    setCompany,
    department,
    setDepartment,
    role,
    setRole,
    designation,
    setDesignation,
    phone,
    setPhone,
    location,
    setLocation,
    website,
    setWebsite,
    portfolio,
    setPortfolio,
    bio,
    setBio,
    avatarUrl,
    isSaving,
    isUploadingAvatar,
    fileInputRef,
    handleAvatarUpload,
    handleSaveProfile,
    profileCompletion,
    theme,
    setTheme,
    resolvedTheme,
    systemTheme,
    hasManualOverride,
    resetToSystem,
    saveSetting,
    displayLanguage,
    setDisplayLanguage,
    displayTimezone,
    setDisplayTimezone,
    workspaceName,
    setWorkspaceName,
    workspaceRegion,
    setWorkspaceRegion,
  } = props;

  if (activeTab === "overview") {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
              <LayoutDashboard className="h-5 w-5 text-zinc-200" /> Settings Overview
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">Summary of platform parameters, user identity, and active usage statistics.</p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" /> Systems Operational
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
            <span className="text-[9px] uppercase font-bold text-zinc-500 block">User Account</span>
            <span className="font-bold text-zinc-50 truncate block">{fullName || user?.email}</span>
            <span className="text-[10px] text-zinc-200 font-semibold">{role || "Member"}</span>
          </div>
          <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
            <span className="text-[9px] uppercase font-bold text-zinc-500 block">Active Plan</span>
            <span className="font-bold text-amber-400 block">{userPlan}</span>
            <span className="text-[10px] text-zinc-500">Enterprise Access</span>
          </div>
          <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
            <span className="text-[9px] uppercase font-bold text-zinc-500 block">Storage Used</span>
            <span className="font-bold text-blue-400 block">{(storageBytes / (1024 * 1024)).toFixed(2)} MB</span>
            <div className="h-1.5 bg-[#111114] rounded-full mt-1.5">
              <div
                className="h-full bg-blue-500 rounded-full"
                style={{ width: `${Math.min(100, (storageBytes / (1024 * 1024 * 1024)) * 10)}%` }}
              />
            </div>
          </div>
          <div className="p-4 rounded-xl bg-[#09090b]/40 border border-zinc-800 space-y-1">
            <span className="text-[9px] uppercase font-bold text-zinc-500 block">API Secret Keys</span>
            <span className="font-bold text-emerald-400 block">{apiKeysCount} Active</span>
            <span className="text-[10px] text-zinc-500">Authorized endpoints</span>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-zinc-800/80 border border-zinc-700 space-y-3">
          <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wider flex items-center gap-1.5">
            <Zap className="h-3.5 w-3.5 text-zinc-200" /> Administrative Quick Shortcuts
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setActiveTab("profile")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
              <User className="h-3.5 w-3.5 mr-1" /> Edit Profile
            </Button>
            <Button onClick={() => setActiveTab("security")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
              <Shield className="h-3.5 w-3.5 mr-1" /> Security & SSO
            </Button>
            <Button onClick={() => setActiveTab("apikeys")} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
              <Key className="h-3.5 w-3.5 mr-1" /> API Keys & OAuth
            </Button>
            <Button onClick={handleBackupWorkspace} size="sm" variant="outline" className="border-zinc-700 text-zinc-200 hover:bg-zinc-900 text-xs rounded-xl">
              <Download className="h-3.5 w-3.5 mr-1" /> Export Backup
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="h-4 w-4" /> Recent Security Activity
          </h3>
          <div className="space-y-2 text-xs">
            {auditLogs.slice(0, 4).map((log) => (
              <div key={log.id} className="p-3 rounded-xl bg-[#09090b]/30 border border-zinc-800 flex items-center justify-between text-zinc-300">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-zinc-200" />
                  <span className="font-semibold text-zinc-200">{log.action}</span>
                </div>
                <span className="text-[10px] text-zinc-500 font-mono">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="p-4 text-center text-zinc-500 text-xs bg-[#09090b]/20 rounded-xl border border-zinc-800">
                No recent audit logs logged.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === "profile") {
    return (
      <div className="space-y-6">
        <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-bold text-amber-300 text-sm">Please Update With Your Original Profile Details</h4>
            <p className="text-xs text-amber-200/80 leading-relaxed">
              Placeholder profile data has been removed. Please enter your authentic full name, organization, job title, phone number, and location below so your team members and workspace collaborators can identify you accurately.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6 pb-4 border-b border-zinc-800">
          <div className="relative">
            <div className="h-20 w-20 rounded-2xl bg-zinc-900 border border-zinc-700 flex items-center justify-center text-zinc-200 font-bold text-2xl overflow-hidden shadow-lg">
              {avatarUrl ? <img loading="lazy" src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" /> : initials}
            </div>
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploadingAvatar}
              className="absolute -bottom-2 -right-2 p-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-50 rounded-xl border border-zinc-700 shadow-md"
            >
              {isUploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
            </button>
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-zinc-50">{fullName || user?.email}</h3>
            <p className="text-xs text-zinc-400">{user?.email}</p>
            <div className="flex items-center gap-2 mt-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-zinc-900 text-zinc-200 border border-zinc-700">
                {role || "Member"}
              </span>
              <span className="text-xs text-emerald-400 font-bold">Completeness: {profileCompletion}%</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Full Name <span className="text-amber-400">*</span></label>
            <Input type="text" placeholder="e.g. Jordan Rivera" value={fullName} onChange={(e) => setFullName(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Username</label>
            <Input type="text" placeholder="e.g. jrivera" value={username} onChange={(e) => setUsername(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Company / Organization <span className="text-amber-400">*</span></label>
            <Input type="text" placeholder="e.g. Acme Corp" value={company} onChange={(e) => setCompany(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Department</label>
            <Input type="text" placeholder="e.g. Data Analytics" value={department} onChange={(e) => setDepartment(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Job Role / Title</label>
            <Input type="text" placeholder="e.g. Senior Data Analyst" value={role} onChange={(e) => setRole(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Designation</label>
            <Input type="text" placeholder="e.g. Lead Engineer" value={designation} onChange={(e) => setDesignation(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Phone Number</label>
            <Input type="text" placeholder="e.g. +1 (555) 000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Location / Country</label>
            <Input type="text" placeholder="e.g. San Francisco, CA" value={location} onChange={(e) => setLocation(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Personal / Organization Website</label>
            <Input type="text" placeholder="e.g. https://example.com" value={website} onChange={(e) => setWebsite(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
          <div className="space-y-1.5">
            <label className="text-zinc-300 font-medium block">Portfolio / GitHub Profile</label>
            <Input type="text" placeholder="e.g. https://github.com/yourusername" value={portfolio} onChange={(e) => setPortfolio(e.target.value)} className="bg-[#09090b]/60 border-zinc-800 rounded-xl placeholder:text-zinc-600" />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-zinc-300 font-medium block text-xs">Bio & Executive Summary</label>
          <textarea
            placeholder="Write a brief summary of your role, responsibilities, or expertise..."
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 bg-[#09090b]/40 border border-zinc-800 rounded-xl text-xs text-zinc-200 focus:outline-none focus:border-zinc-700 placeholder:text-zinc-600"
          />
        </div>

        <div className="pt-4 border-t border-zinc-800 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-zinc-50 text-xs flex items-center gap-2">
                <Laptop className="h-4 w-4 text-zinc-200" /> Color Theme & OS Synchronization
              </h4>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Automatically sync with your operating system preference (<code className="text-zinc-200 font-mono text-[10px]">prefers-color-scheme</code>) or select a manual override.
              </p>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#111114] border border-zinc-800 text-[10px] text-zinc-400 shrink-0">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>OS Detected:</span>
              <span className="font-bold text-zinc-200 capitalize">{systemTheme}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setTheme("system");
                saveSetting("theme", "system");
                toast.success(`Theme set to Auto-Sync with OS (${systemTheme} mode active)`);
              }}
              className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                theme === "system"
                  ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                  : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2 font-bold text-zinc-200">
                  <Monitor className="h-4 w-4 text-zinc-200" />
                  <span>System Preference</span>
                </div>
                {theme === "system" && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                    Active
                  </span>
                )}
              </div>
              <div>
                <p className="text-[11px] text-zinc-400 leading-snug">
                  Tracks <span className="font-mono text-zinc-200">prefers-color-scheme</span> in real time.
                </p>
                <span className="text-[10px] text-zinc-200/80 font-mono mt-1 block">Resolved: {resolvedTheme}</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setTheme("dark");
                saveSetting("theme", "dark");
                toast.success("Theme set to Dark Mode (Manual Override)");
              }}
              className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                theme === "dark"
                  ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                  : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2 font-bold text-zinc-200">
                  <Moon className="h-4 w-4 text-zinc-200" />
                  <span>Dark Mode</span>
                </div>
                {theme === "dark" && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                    Manual
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">High contrast deep slate surfaces optimized for analytical focus.</p>
            </button>

            <button
              type="button"
              onClick={() => {
                setTheme("light");
                saveSetting("theme", "light");
                toast.success("Theme set to Light Mode (Manual Override)");
              }}
              className={`p-3.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-3 relative cursor-pointer ${
                theme === "light"
                  ? "bg-zinc-900 border-zinc-700 text-zinc-50 shadow-md ring-1 ring-zinc-700"
                  : "bg-[#09090b]/40 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div className="flex items-center gap-2 font-bold text-zinc-200">
                  <Sun className="h-4 w-4 text-amber-400" />
                  <span>Light Mode</span>
                </div>
                {theme === "light" && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-zinc-800/80 text-zinc-200 border border-zinc-700">
                    Manual
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400 leading-snug">Crisp daylight presentation with balanced luminous contrast.</p>
            </button>
          </div>

          {hasManualOverride && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-[11px]">
              <span className="text-zinc-200">Manual override is active ({theme} mode). OS preferences are bypassed.</span>
              <button
                type="button"
                onClick={() => {
                  resetToSystem();
                  saveSetting("theme", "system");
                  toast.success("Reverted to automatic OS synchronization.");
                }}
                className="font-bold text-zinc-200 hover:text-zinc-200 underline cursor-pointer"
              >
                Reset to OS Sync
              </button>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-zinc-800 space-y-4">
          <h4 className="font-bold text-zinc-50 text-xs flex items-center gap-2">
            <Globe className="h-4 w-4 text-zinc-200" /> Regional & Language Preferences
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <label className="text-zinc-400 font-semibold">Display Language</label>
              <select
                value={displayLanguage}
                onChange={(e) => {
                  setDisplayLanguage(e.target.value);
                  saveSetting("displayLanguage", e.target.value);
                  toast.success("Display language preference saved");
                }}
                className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
              >
                <option value="en">English (US - International)</option>
                <option value="es">Español (Spanish)</option>
                <option value="de">Deutsch (German)</option>
                <option value="fr">Français (French)</option>
                <option value="ja">日本語 (Japanese)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-zinc-400 font-semibold">Primary Timezone</label>
              <select
                value={displayTimezone}
                onChange={(e) => {
                  setDisplayTimezone(e.target.value);
                  saveSetting("displayTimezone", e.target.value);
                  toast.success("Timezone preference saved");
                }}
                className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700"
              >
                <option value="UTC">UTC (Universal Coordinated Time)</option>
                <option value="Asia/Kolkata">Asia/Kolkata (IST - GMT +5:30)</option>
                <option value="America/New_York">America/New_York (EST - GMT -5:00)</option>
                <option value="America/Los_Angeles">America/Los_Angeles (PST - GMT -8:00)</option>
                <option value="Europe/London">Europe/London (GMT +0:00)</option>
                <option value="Europe/Frankfurt">Europe/Frankfurt (CET - GMT +1:00)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-zinc-800">
          <p className="text-[11px] text-zinc-400">
            <span className="text-amber-400 font-semibold">*</span> Completing your profile details improves workspace collaboration and identity verification.
          </p>
          <Button onClick={handleSaveProfile} disabled={isSaving} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200 font-semibold text-xs rounded-xl px-5 py-2 flex items-center gap-2 shrink-0">
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            Save Original Profile Details
          </Button>
        </div>
      </div>
    );
  }

  if (activeTab === "workspace") {
    return (
      <div className="space-y-6 text-xs">
        <div>
          <h3 className="text-lg font-bold text-zinc-50 flex items-center gap-2">
            <Building className="h-5 w-5 text-zinc-200" /> Workspace & Team Parameters
          </h3>
          <p className="text-xs text-zinc-400 mt-0.5">Manage workspace details, deployment clusters, corporate entity name, and team member permissions.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-zinc-400">Workspace Name</label>
            <Input
              type="text"
              value={workspaceName}
              onChange={(e) => {
                setWorkspaceName(e.target.value);
                saveSetting("workspaceName", e.target.value);
              }}
              className="bg-[#09090b]/60 border-zinc-800 rounded-xl text-zinc-50 font-semibold"
            />
          </div>
          <div className="space-y-1.5 font-mono">
            <label className="text-zinc-400">Active Deployment Region</label>
            <select
              className="w-full h-10 px-3 py-1.5 text-xs rounded-xl border border-zinc-800 bg-[#09090b]/60 text-zinc-200 focus:outline-none focus:border-zinc-700 font-sans"
              value={workspaceRegion}
              onChange={(e) => {
                setWorkspaceRegion(e.target.value);
                saveSetting("workspaceRegion", e.target.value);
                toast.success("Workspace region updated");
              }}
            >
              <option value="us-central1 (Iowa)">us-central1 (Iowa, USA)</option>
              <option value="asia-south1 (Mumbai)">asia-south1 (Mumbai, India)</option>
              <option value="europe-west3 (Frankfurt)">europe-west3 (Frankfurt, Germany)</option>
            </select>
          </div>
        </div>

        <div className="p-4 bg-[#09090b]/40 border border-zinc-800 rounded-xl space-y-1.5">
          <label className="text-zinc-400 font-semibold">Corporate Entity Name</label>
          <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Acme Corp" className="bg-[#09090b]/60 border-zinc-800 rounded-xl" />
        </div>

        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-1.5">
              <Users className="h-4 w-4 text-zinc-200" /> Team Member Access
            </h4>
            <Button onClick={() => navigate("/workspace/organization")} size="sm" className="h-7 text-[10px] bg-zinc-100 text-zinc-950 hover:bg-zinc-200 rounded-lg px-3">
              Manage Team
            </Button>
          </div>
          <div className="p-3 bg-[#09090b]/30 border border-zinc-800 rounded-xl flex items-center justify-between">
            <div>
              <span className="font-bold text-zinc-50 block">{fullName || user?.email}</span>
              <span className="text-zinc-500 text-[10px]">{user?.email}</span>
            </div>
            <span className="px-2.5 py-0.5 bg-zinc-900 text-zinc-200 border border-zinc-700 rounded font-bold text-[10px]">
              {role || "Member"}
            </span>
          </div>
        </div>

        <div className="pt-4 border-t border-zinc-800/60">
          <div className="p-4 rounded-xl border border-red-500/20 bg-red-500/5 flex items-center justify-between gap-3">
            <div>
              <h4 className="font-bold text-red-400 text-sm">Organization Governance</h4>
              <p className="text-zinc-400 mt-0.5 text-xs">Manage workspace roles, invitations, and membership changes in Team settings.</p>
            </div>
            <Button onClick={() => navigate("/workspace/organization")} variant="outline" className="border-red-500/30 text-red-300 hover:bg-red-500/10 rounded-xl text-xs shrink-0">
              Open Team Settings
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}
