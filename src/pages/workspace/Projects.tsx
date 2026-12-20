import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { 
  Plus, Search, Filter, FolderKanban, Star, Clock, MoreVertical, 
  Archive, Trash2, Copy, Layers, Activity, Share2,
  CheckSquare, Square, ChevronDown, ChevronUp, ListTodo,
  Wand2, Zap, Sparkles, Edit3, ArrowUpRight, Loader2
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ProjectWizard } from "@/components/ui/project-wizard";
import { motion, AnimatePresence } from "motion/react";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { ShareDialog } from "@/components/ShareDialog";
import { createNotification } from "@/lib/notifications";
import { Skeleton } from "@/components/ui/skeleton";
import { encryptField, decryptField, isFieldEncrypted } from "@/lib/encryption";
import {
  fetchWorkspaceProjects,
  createWorkspaceProject,
  updateWorkspaceProject,
  deleteWorkspaceProject,
} from "@/lib/workspaceApi";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1 } }
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 24 } }
};

function ProjectRoadmapMilestones({ projectId }: { projectId: string }) {
  const { session } = useAuthStore();
  const [isOpen, setIsOpen] = useState(false);
  const [milestones, setMilestones] = useState<{ id?: string; label: string; checked: boolean }[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const fetchMilestones = async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/v1/projects/${projectId}/milestones`, {
        headers: {
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      const json = await response.json();
      if (json.success && json.data && json.data.length > 0) {
        setMilestones(json.data.map((m: any) => ({
          id: m.id,
          label: m.label,
          checked: m.is_checked
        })));
      } else {
        initializeDefault();
      }
    } catch (e) {
      initializeDefault();
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (projectId) {
      fetchMilestones();
    }
  }, [projectId, session]);

  const saveMilestones = async (updated: any[]) => {
    try {
      await fetch(`/api/v1/projects/${projectId}/milestones`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ milestones: updated })
      });
    } catch (e) {
      console.error("Failed to save milestones", e);
    }
  };

  const initializeDefault = () => {
    const defaults = [
      { label: "Define Investigation Scope", checked: false },
      { label: "Link & Clean Datasets", checked: false },
      { label: "Conduct AI Statistical Audit", checked: false },
      { label: "Train Forecasting Models", checked: false },
    ];
    setMilestones(defaults);
    // Don't auto-save defaults unless user interacts
  };

  const toggleMilestone = (label: string) => {
    const updated = milestones.map((m) =>
      m.label === label ? { ...m, checked: !m.checked } : m
    );
    setMilestones(updated);
    saveMilestones(updated);
    
    // Check if fully complete to offer praise toast
    const totalChecked = updated.filter(m => m.checked).length;
    if (totalChecked === updated.length) {
      toast.success("Outstanding! All investigation milestones checked for this project! 🎉");
    }
  };

  const completedCount = milestones.filter((m) => m.checked).length;
  const progressPercent = milestones.length > 0 ? Math.round((completedCount / milestones.length) * 100) : 0;

  return (
    <div className="mt-4 bg-[#09090b]/40 rounded-xl border border-zinc-800 p-3 space-y-2.5">
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between cursor-pointer group/header"
      >
        <div className="flex items-center gap-2">
          <ListTodo className="h-4 w-4 text-zinc-200" />
          <span className="text-xs font-bold text-zinc-300 group-hover/header:text-zinc-50 transition-colors">
            Roadmap Milestones
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${progressPercent === 100 ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-900 text-zinc-200"}`}>
            {progressPercent}% Done
          </span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          )}
        </div>
      </div>

      <div className="w-full bg-zinc-800/60 h-1.5 rounded-full overflow-hidden">
        <div
          className="bg-zinc-200 h-full rounded-full transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden pt-2 space-y-2 border-t border-zinc-800/40 mt-2"
          >
            {milestones.map((m, idx) => (
              <div
                key={m.id || `m-${idx}`}
                onClick={() => toggleMilestone(m.label)}
                className="flex items-center gap-2.5 p-1.5 rounded hover:bg-[#111114] cursor-pointer text-xs group"
              >
                {m.checked ? (
                  <CheckSquare className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <Square className="h-4 w-4 text-zinc-500 group-hover:text-zinc-400 shrink-0" />
                )}
                <span className={`transition-colors ${m.checked ? "text-zinc-400 line-through" : "text-zinc-300 group-hover:text-zinc-50"}`}>
                  {m.label}
                </span>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function Projects() {
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [shareTitle, setShareTitle] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [pendingDeleteProject, setPendingDeleteProject] = useState<{ id: string; name: string } | null>(null);
  const [renamingProject, setRenamingProject] = useState<{ id: string; name: string } | null>(null);
  const [renameInput, setRenameInput] = useState("");

  useEffect(() => {
    if (searchParams.get("newProject") === "true") {
      setIsWizardOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams]);

  const selectedWorkspaceId = useWorkspaceStore(state => state.selectedWorkspaceId);
  const [projects, setProjects] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadProjects = async () => {
    setIsLoading(true);
    try {
      const data = await fetchWorkspaceProjects();
      const filtered =
        selectedWorkspaceId && selectedWorkspaceId !== "all"
          ? data.filter((p: any) => !p.workspace_id || p.workspace_id === selectedWorkspaceId)
          : data;
      const decrypted = await Promise.all(
        filtered.map(async (p: any) => {
          let desc = p.description || "";
          if (desc && isFieldEncrypted(desc)) {
            desc = await decryptField(desc, user?.id || "vivexa_default_salt");
          }
          return { ...p, description: desc };
        })
      );
      setProjects(decrypted);
    } catch (err) {
      console.error(err);
      setProjects([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadProjects();
    }
  }, [user, selectedWorkspaceId]);

  const toggleFavorite = async (id: string) => {
    const proj = projects.find(p => p.id === id);
    if (!proj) return;
    const newFav = !proj.is_favorite;
    setProjects(projects.map(p => p.id === id ? { ...p, is_favorite: newFav } : p));
    try {
      await updateWorkspaceProject(id, { is_favorite: newFav });
    } catch (err: any) {
      setProjects(projects.map(p => p.id === id ? { ...p, is_favorite: !newFav } : p));
      toast.error(err.message || "Failed to update favorite");
    }
  };

  const deleteProject = (id: string) => {
    const targetProject = projects.find(p => p.id === id);
    setPendingDeleteProject({ id, name: targetProject?.name || "Untitled" });
  };

  const confirmDeleteProject = async () => {
    if (!pendingDeleteProject) return;
    const { id, name } = pendingDeleteProject;
    setPendingDeleteProject(null);
    try {
      await deleteWorkspaceProject(id);
      setProjects(prev => prev.filter(p => p.id !== id));
      toast.success(`Project "${name}" deleted.`);
      createNotification({
        title: "Project Deleted",
        message: `Project "${name}" was deleted from your workspace.`,
        type: "project_deleted",
        priority: "medium",
        actionUrl: "/workspace/projects"
      });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete project");
    }
  };

  const toggleArchive = async (id: string, currentStatus: string) => {
    const newStatus = currentStatus === 'Archived' ? 'Active' : 'Archived';
    setProjects(projects.map(p => p.id === id ? { ...p, status: newStatus, is_archived: newStatus === 'Archived' } : p));
    try {
      await updateWorkspaceProject(id, { status: newStatus, is_archived: newStatus === 'Archived' });
      toast.success(newStatus === 'Archived' ? "Project archived." : "Project restored.");
    } catch (err: any) {
      setProjects(projects.map(p => p.id === id ? { ...p, status: currentStatus, is_archived: currentStatus === 'Archived' } : p));
      toast.error(err.message || "Failed to update archive status");
    }
  };

  const renameProject = (id: string, currentName: string) => {
    setRenamingProject({ id, name: currentName });
    setRenameInput(currentName);
  };

  const submitRenameProject = async () => {
    if (!renamingProject) return;
    const trimmed = renameInput.trim();
    if (!trimmed || trimmed === renamingProject.name) {
      setRenamingProject(null);
      return;
    }
    const { id } = renamingProject;
    setRenamingProject(null);
    try {
      await updateWorkspaceProject(id, { name: trimmed });
      setProjects(prev => prev.map(p => p.id === id ? { ...p, name: trimmed } : p));
      toast.success("Project renamed.");
    } catch (err: any) {
      toast.error(err.message || "Failed to rename project");
    }
  };

  const shareProject = async (id: string, currentName: string) => {
    setShareTitle(`Project: ${currentName}`);
    setShareUrl(`${window.location.origin}/workspace/projects/${id}`);
    setIsShareDialogOpen(true);
  };

  const handleAIRefineProject = async (id: string, name: string) => {
    const toastId = toast.loading(`Refining project "${name}" with Free Open-Source LLM...`);
    try {
      const { session } = useAuthStore.getState();
      const res = await fetch(`/api/v1/projects/${id}/refine-ai`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        }
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Project "${name}" successfully refined with AI executive scope & milestones!`, { id: toastId });
        loadProjects();
      } else {
        throw new Error(json.error || "Failed to refine project");
      }
    } catch (err: any) {
      toast.error(err.message || "AI Refinement failed", { id: toastId });
    }
  };

  const handleUpgradeProject = async (id: string, name: string) => {
    const toastId = toast.loading(`Upgrading compute tier for "${name}"...`);
    try {
      const { session } = useAuthStore.getState();
      const res = await fetch(`/api/v1/projects/${id}/upgrade`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ requested_tier: 'Enterprise' })
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Project "${name}" compute tier upgraded to Enterprise Vector Cluster!`, { id: toastId });
        loadProjects();
      } else {
        throw new Error(json.error || "Failed to upgrade project tier");
      }
    } catch (err: any) {
      toast.error(err.message || "Upgrade failed", { id: toastId });
    }
  };

  const filteredProjects = useMemo(() => {
    return projects.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) || p.description?.toLowerCase().includes(search.toLowerCase());
      const matchesFilter = filter === "All" || 
                           (filter === "Favorites" && p.is_favorite) || 
                           (filter === "Active" && p.status?.toLowerCase() === "active" && !p.is_archived) ||
                           (filter === "Archived" && (p.is_archived || p.status === 'Archived'));
      return matchesSearch && matchesFilter;
    });
  }, [projects, search, filter]);

  return (
    <div className="space-y-6 relative z-10 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-zinc-50 mb-2 flex items-center gap-3">
            <div className="p-2 rounded-xl bg-zinc-900 border border-zinc-700">
              <FolderKanban className="h-6 w-6 text-zinc-200" />
            </div>
            Projects
          </h1>
          <p className="text-sm text-zinc-400">Manage your analytical workspaces and investigations.</p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          <Button 
            onClick={() => setIsWizardOpen(true)}
            className="w-full sm:w-auto group relative overflow-hidden bg-zinc-100 text-zinc-950 hover:bg-zinc-200 border-0 transition-all hover:"
          >
            <div className="absolute inset-0 bg-[#111114] -translate-x-full group-hover:translate-x-full transition-transform duration-700" />
            <Plus className="h-4 w-4 mr-2" />
            New Project
          </Button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-4 bg-[#111114] p-4 rounded-2xl border border-zinc-800/60 backdrop-blur-xl shadow-xl">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input 
            type="text" 
            placeholder="Search projects..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-zinc-800/50 border border-zinc-700/50 rounded-xl text-sm text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-500/20 focus:border-zinc-700 transition-all"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {["All", "Favorites", "Active", "Archived"].map(f => (
            <Button 
              key={f}
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
              className={` ${filter === f 
                  ? 'bg-zinc-700 text-zinc-50 shadow-inner border-transparent' 
                  : 'bg-zinc-800/30 border-zinc-700/50 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'} rounded-xl transition-all`}
            >
              {f === "Favorites" && <Star className="h-3.5 w-3.5 mr-2" />}
              {f}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map(i => (
            <Card key={i} className="h-[380px] bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col p-6 space-y-6">
              <div className="flex justify-between items-start">
                <Skeleton className="h-10 w-10 rounded-xl" />
                <div className="flex gap-2">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <Skeleton className="h-8 w-8 rounded-full" />
                </div>
              </div>
              <Skeleton className="h-6 w-3/4 rounded-md" />
              <Skeleton className="h-4 w-full rounded-md" />
              <Skeleton className="h-20 w-full rounded-xl" />
              <div className="mt-auto pt-4 flex justify-between">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-6 w-16 rounded-md" />
              </div>
            </Card>
          ))}
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="flex flex-col h-64 items-center justify-center space-y-4 bg-[#111114] border border-zinc-800/60 rounded-2xl">
          <FolderKanban className="h-12 w-12 text-zinc-500 opacity-50" />
          <h2 className="text-xl font-bold text-zinc-300">No projects found</h2>
          <p className="text-zinc-400 max-w-sm text-center">Create a new project to start organizing your datasets and analyses.</p>
          <Button onClick={() => setIsWizardOpen(true)} className="mt-4 bg-zinc-100 text-zinc-950 hover:bg-zinc-200">Create Project</Button>
        </div>
      ) : (
        <motion.div 
          variants={container}
          initial="hidden"
          animate="show"
          className="grid gap-6 md:grid-cols-2 lg:grid-cols-3"
        >
          <AnimatePresence>
            {filteredProjects.map((project) => {
              const colorMap: Record<string, { glow: string; badge: string; icon: string }> = {
                indigo: { glow: "from-indigo-500/5", badge: "bg-indigo-500/10 border-indigo-500/20", icon: "text-indigo-400" },
                cyan: { glow: "from-cyan-500/5", badge: "bg-cyan-500/10 border-cyan-500/20", icon: "text-cyan-400" },
                emerald: { glow: "from-emerald-500/5", badge: "bg-emerald-500/10 border-emerald-500/20", icon: "text-emerald-400" },
                amber: { glow: "from-amber-500/5", badge: "bg-amber-500/10 border-amber-500/20", icon: "text-amber-400" },
                rose: { glow: "from-rose-500/5", badge: "bg-rose-500/10 border-rose-500/20", icon: "text-rose-400" },
                violet: { glow: "from-violet-500/5", badge: "bg-violet-500/10 border-violet-500/20", icon: "text-violet-400" },
                blue: { glow: "from-blue-500/5", badge: "bg-blue-500/10 border-blue-500/20", icon: "text-blue-400" },
                purple: { glow: "from-purple-500/5", badge: "bg-purple-500/10 border-purple-500/20", icon: "text-purple-400" },
              };
              const theme = colorMap[project.color || "indigo"] || colorMap.indigo;
              return (
              <motion.div key={project.id} variants={itemVariants} layout exit={{ opacity: 0, scale: 0.9 }}>
                <Card className="h-full bg-[#111114] border-zinc-800/50 backdrop-blur-xl flex flex-col group overflow-hidden relative shadow-xl hover:shadow-2xl hover:border-zinc-700/50 transition-all duration-300">
                  <div className={`absolute inset-0 bg-gradient-to-br ${theme.glow} to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500`} />
                  
                  <CardHeader className="pb-4 relative z-10">
                    <div className="flex justify-between items-start mb-2">
                      <div className={`p-2 rounded-xl border ${theme.badge} group-hover:scale-110 transition-transform`}>
                        <Layers className={`h-5 w-5 ${theme.icon}`} />
                      </div>
                      <div className="flex items-center gap-1">
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); toggleFavorite(project.id); }}
                          className={`h-8 w-8 rounded-full ${project.is_favorite ? 'text-amber-400 hover:text-amber-300 bg-amber-400/10 hover:bg-amber-400/20' : 'text-zinc-500 hover:text-zinc-50 hover:bg-zinc-800'} transition-colors`}
                        >
                          <Star className={`h-4 w-4 ${project.is_favorite ? 'fill-amber-400' : ''}`} />
                        </Button>
                        
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); handleAIRefineProject(project.id, project.name); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-cyan-400 hover:bg-cyan-400/10 transition-colors"
                          title="Refine with Free Open-Source LLM"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                        </Button>

                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); handleUpgradeProject(project.id, project.name); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-amber-400 hover:bg-amber-400/10 transition-colors"
                          title="Upgrade Compute Tier"
                        >
                          <Zap className="h-3.5 w-3.5" />
                        </Button>

                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); shareProject(project.id, project.name); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors"
                          title="Share Project"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </Button>
                        
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); renameProject(project.id, project.name); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-zinc-50 hover:bg-zinc-800 transition-colors"
                          title="Rename / Edit Project"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); toggleArchive(project.id, project.status); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-amber-400 hover:bg-amber-400/10 transition-colors"
                          title="Archive/Restore Project"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          onClick={(e) => { e.preventDefault(); deleteProject(project.id); }}
                          className="h-8 w-8 rounded-full text-zinc-500 hover:text-red-400 hover:bg-red-400/10 transition-colors"
                          title="Delete Project"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
  
                      </div>
                    </div>
                    <Link to={`/workspace/projects/${project.id}`}>
                      <h3 className="text-lg font-bold text-zinc-200 group-hover:text-zinc-50 transition-colors line-clamp-1">{project.name}</h3>
                    </Link>
                  </CardHeader>
                  <CardContent className="flex-1 flex flex-col relative z-10">
                    <p className="text-sm text-zinc-400 mb-6 flex-1 line-clamp-2">{project.description || 'No description provided.'}</p>
                    
                    <ProjectRoadmapMilestones projectId={project.id} />

                    <div className="flex items-center justify-between text-xs text-zinc-500 pt-4 border-t border-zinc-800/60 mt-4">
                      <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> {new Date(project.updated_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md ${project.status === 'Completed' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-zinc-800 text-zinc-400'} font-medium`}>
                          {project.status || 'Active'}
                        </span>
                        <Link to={`/workspace/projects/${project.id}`}>
                          <Button variant="ghost" size="sm" className="h-6 px-2 text-zinc-200 hover:text-zinc-200 hover:bg-zinc-900 ml-2">
                            View
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      )}

      {isWizardOpen && (
        <ProjectWizard 
          isOpen={isWizardOpen}
          onClose={() => setIsWizardOpen(false)} 
          onComplete={async (newProject) => {
            if (user) {
              try {
                const created = await createWorkspaceProject({
                  name: newProject.name,
                  description: await encryptField(newProject.description || "", user.id),
                  industry: newProject.industry,
                  goal: newProject.goal,
                  currency: newProject.currency,
                  units: newProject.units,
                  theme: newProject.theme || 'indigo',
                  privacy: newProject.privacy,
                  workspace_id: selectedWorkspaceId !== "all" ? selectedWorkspaceId : undefined,
                });
                toast.success(`Project "${newProject.name}" created successfully!`);
                createNotification({
                  title: "Project Created",
                  message: `New project "${newProject.name}" was successfully created.`,
                  type: "project_created",
                  priority: "medium",
                  actionUrl: `/workspace/projects/${created.id}`
                });
                loadProjects();
              } catch (apiErr: any) {
                toast.error(apiErr.message || "Failed to create project");
              }
            }
            setIsWizardOpen(false);
          }}
        />
      )}

      {/* Inline Rename Modal */}
      {renamingProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-zinc-50">Rename Project</h3>
            <input
              type="text"
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitRenameProject()}
              autoFocus
              className="w-full bg-[#09090b] border border-zinc-800 rounded-xl px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:border-zinc-600"
              placeholder="Project name"
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setRenamingProject(null)} className="text-zinc-400 hover:text-zinc-50">
                Cancel
              </Button>
              <Button onClick={submitRenameProject} className="bg-zinc-100 text-zinc-950 hover:bg-zinc-200">
                Save Name
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Delete Confirmation Modal */}
      {pendingDeleteProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <h3 className="text-lg font-bold text-zinc-50">Delete Project</h3>
            <p className="text-sm text-zinc-400">
              Permanently delete <span className="text-zinc-100 font-medium">"{pendingDeleteProject.name}"</span>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setPendingDeleteProject(null)} className="text-zinc-400 hover:text-zinc-50">
                Cancel
              </Button>
              <Button onClick={confirmDeleteProject} className="bg-rose-600 text-white hover:bg-rose-500">
                Delete Project
              </Button>
            </div>
          </div>
        </div>
      )}

      <ShareDialog
        isOpen={isShareDialogOpen}
        onClose={() => setIsShareDialogOpen(false)}
        title={shareTitle}
        shareUrl={shareUrl}
      />
    </div>
  );
}
